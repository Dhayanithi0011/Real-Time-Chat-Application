const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "http://localhost:5173", // Vite default
    methods: ["GET", "POST"]
  }
});

/*
 In-memory demo stores
 - users: map socketId -> { username }
 - rooms: { roomName: { users: Set(username), messages: [{from, text, time, privateTo?}] } }
 - userSockets: map username -> Set(socketId)  (to support multiple tabs)
*/
const users = new Map();
const userSockets = new Map();
const rooms = {}; // e.g. rooms["general"] = { users: Set(), messages: [] }

function addSocketForUser(username, socketId) {
  if (!userSockets.has(username)) userSockets.set(username, new Set());
  userSockets.get(username).add(socketId);
}
function removeSocketForUser(username, socketId) {
  if (!userSockets.has(username)) return;
  userSockets.get(username).delete(socketId);
  if (userSockets.get(username).size === 0) userSockets.delete(username);
}
function getSocketsForUser(username) {
  return userSockets.get(username) ? Array.from(userSockets.get(username)) : [];
}

io.on("connection", (socket) => {
  console.log("socket connected:", socket.id);

  // register user (client emits 'register' with username)
  socket.on("register", (username, cb) => {
    username = String(username).trim();
    if (!username) return cb && cb({ ok: false, error: "Invalid username" });

    users.set(socket.id, { username });
    addSocketForUser(username, socket.id);

    // send back list of active rooms
    const roomList = Object.keys(rooms);
    cb && cb({ ok: true, rooms: roomList, username });

    // notify all clients of new online user presence (simple broadcast)
    io.emit("presence_update", { onlineUsers: Array.from(userSockets.keys()) });
  });

  // join room
  socket.on("join_room", ({ room }, cb) => {
    const user = users.get(socket.id);
    if (!user) return cb && cb({ ok: false, error: "Not registered" });
    room = String(room || "general");

    if (!rooms[room]) rooms[room] = { users: new Set(), messages: [] };

    socket.join(room);
    rooms[room].users.add(user.username);

    // send room history + members
    const history = rooms[room].messages.slice(-200); // last 200 messages
    const members = Array.from(rooms[room].users);

    // notify room that user joined
    io.to(room).emit("room_users", { room, members });

    cb && cb({ ok: true, room, history, members });
  });

  // leave room
  socket.on("leave_room", ({ room }, cb) => {
    const user = users.get(socket.id);
    if (!user) return cb && cb({ ok: false, error: "Not registered" });
    room = String(room || "general");

    socket.leave(room);
    if (rooms[room]) {
      rooms[room].users.delete(user.username);
      io.to(room).emit("room_users", { room, members: Array.from(rooms[room].users) });
    }
    cb && cb({ ok: true });
  });

  // send message to room
  socket.on("room_message", ({ room, text }, cb) => {
    const user = users.get(socket.id);
    if (!user) return cb && cb({ ok: false, error: "Not registered" });
    room = String(room || "general");
    text = String(text || "").trim();
    if (!text) return cb && cb({ ok: false, error: "Empty message" });

    const msg = {
      from: user.username,
      text,
      time: Date.now()
    };

    // store
    if (!rooms[room]) rooms[room] = { users: new Set(), messages: [] };
    rooms[room].messages.push(msg);

    // broadcast to room
    io.to(room).emit("room_message", { room, message: msg });
    cb && cb({ ok: true });
  });

  // private message
  socket.on("private_message", ({ to, text }, cb) => {
    const user = users.get(socket.id);
    if (!user) return cb && cb({ ok: false, error: "Not registered" });
    to = String(to || "").trim();
    text = String(text || "").trim();
    if (!to || !text) return cb && cb({ ok: false, error: "Invalid payload" });

    const msg = { from: user.username, to, text, time: Date.now(), private: true };

    // Send to every socket of the recipient and also to sender's sockets (so message appears in all tabs)
    const targetSocketIds = getSocketsForUser(to);
    const senderSockets = getSocketsForUser(user.username);
    const sendTo = new Set([...targetSocketIds, ...(senderSockets || [])]);
    sendTo.forEach((sid) => {
      io.to(sid).emit("private_message", msg);
    });
    cb && cb({ ok: true });
  });

  // create room
  socket.on("create_room", ({ room }, cb) => {
    room = String(room || "").trim();
    if (!room) return cb && cb({ ok: false, error: "Invalid room name" });
    if (!rooms[room]) rooms[room] = { users: new Set(), messages: [] };
    io.emit("room_list", { rooms: Object.keys(rooms) });
    cb && cb({ ok: true, room });
  });

  socket.on("disconnect", () => {
    const user = users.get(socket.id);
    if (user) {
      // remove from rooms lists
      for (const roomName in rooms) {
        if (rooms[roomName].users.has(user.username)) {
          rooms[roomName].users.delete(user.username);
          io.to(roomName).emit("room_users", { room: roomName, members: Array.from(rooms[roomName].users) });
        }
      }
      removeSocketForUser(user.username, socket.id);
      users.delete(socket.id);

      // notify presence
      io.emit("presence_update", { onlineUsers: Array.from(userSockets.keys()) });
    }
    console.log("socket disconnected:", socket.id);
  });
});

// simple API endpoints
app.get("/", (req, res) => res.send("Chat server running"));
app.get("/rooms", (req, res) => res.json({ rooms: Object.keys(rooms) }));

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server running on ${PORT}`));
client