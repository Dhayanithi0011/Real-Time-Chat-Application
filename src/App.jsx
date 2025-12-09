import React, { useEffect, useState, useRef } from "react";
import { io } from "socket.io-client";

const SERVER = "http://localhost:5000"; // change if needed

const socket = io(SERVER, { autoConnect: false });

export default function App() {
  const [connected, setConnected] = useState(false);
  const [username, setUsername] = useState("");
  const [myName, setMyName] = useState("");
  const [rooms, setRooms] = useState([]);
  const [currentRoom, setCurrentRoom] = useState(null);
  const [roomHistory, setRoomHistory] = useState([]);
  const [roomMembers, setRoomMembers] = useState([]);
  const [message, setMessage] = useState("");
  const [privateTo, setPrivateTo] = useState("");
  const [privateMessages, setPrivateMessages] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);

  const messagesEndRef = useRef(null);

  useEffect(() => {
    // socket listeners
    socket.on("connect", () => {
      setConnected(true);
    });
    socket.on("disconnect", () => {
      setConnected(false);
      setMyName("");
    });

    socket.on("room_message", ({ room, message }) => {
      if (room === currentRoom) {
        setRoomHistory((h) => [...h, message]);
      }
    });

    socket.on("room_users", ({ room, members }) => {
      if (room === currentRoom) setRoomMembers(members);
    });

    socket.on("room_list", ({ rooms }) => setRooms(rooms));
    socket.on("presence_update", ({ onlineUsers }) => setOnlineUsers(onlineUsers || []));
    socket.on("private_message", (msg) => {
      setPrivateMessages((p) => [...p, msg]);
    });

    return () => {
      socket.off();
    };
    // eslint-disable-next-line
  }, [currentRoom]);

  useEffect(() => {
    scrollToBottom();
  }, [roomHistory, privateMessages]);

  function scrollToBottom() {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }

  function handleRegister(e) {
    e.preventDefault();
    if (!username.trim()) return;
    socket.connect();
    socket.emit("register", username.trim(), (res) => {
      if (res.ok) {
        setMyName(res.username);
        setRooms(res.rooms || []);
      } else {
        alert(res.error || "Register failed");
      }
    });
  }

  function handleCreateRoom() {
    const r = prompt("Room name:");
    if (!r) return;
    socket.emit("create_room", { room: r }, (res) => {
      if (res.ok) {
        setRooms((prev) => Array.from(new Set([...prev, res.room])));
      } else {
        alert(res.error || "Cannot create");
      }
    });
  }

  function joinRoom(room) {
    if (!room) return;
    socket.emit("join_room", { room }, (res) => {
      if (res.ok) {
        setCurrentRoom(room);
        setRoomHistory(res.history || []);
        setRoomMembers(res.members || []);
      } else {
        alert(res.error || "Failed to join");
      }
    });
  }

  function leaveRoom() {
    if (!currentRoom) return;
    socket.emit("leave_room", { room: currentRoom }, (res) => {
      if (res.ok) {
        setCurrentRoom(null);
        setRoomHistory([]);
        setRoomMembers([]);
      }
    });
  }

  function sendRoomMessage(e) {
    e?.preventDefault();
    if (!message.trim() || !currentRoom) return;
    socket.emit("room_message", { room: currentRoom, text: message.trim() }, (res) => {
      if (res.ok) {
        setMessage("");
      } else {
        alert(res.error || "Failed to send");
      }
    });
  }

  function sendPrivateMessage(e) {
    e?.preventDefault();
    if (!privateTo.trim() || !message.trim()) return;
    socket.emit("private_message", { to: privateTo.trim(), text: message.trim() }, (res) => {
      if (res.ok) {
        setMessage("");
      } else {
        alert(res.error || "Failed to send");
      }
    });
  }

  function renderRoomArea() {
    if (!currentRoom) return <div className="panel empty">Join a room to start chatting.</div>;

    return (
      <div className="panel">
        <div className="panel-header">
          <h3>Room: {currentRoom}</h3>
          <div>
            <button onClick={() => leaveRoom()}>Leave</button>
          </div>
        </div>

        <div className="messages" id="messages">
          {roomHistory.map((m, i) => (
            <div key={i} className={`message ${m.from === myName ? "me" : ""}`}>
              <div className="meta">
                <strong>{m.from}</strong> <span className="time">{new Date(m.time).toLocaleTimeString()}</span>
              </div>
              <div className="text">{m.text}</div>
            </div>
          ))}
          <div ref={messagesEndRef} />
        </div>

        <form className="composer" onSubmit={sendRoomMessage}>
          <input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Type message..." />
          <button type="submit">Send</button>
        </form>
      </div>
    );
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <h2>Realtime Chat</h2>

        {!myName ? (
          <form onSubmit={handleRegister} className="login">
            <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Enter username" />
            <button type="submit">Enter</button>
          </form>
        ) : (
          <div className="user-info">
            <div><strong>{myName}</strong></div>
            <div className={`status ${connected ? "online" : "offline"}`}>{connected ? "online" : "offline"}</div>
          </div>
        )}

        <div className="rooms">
          <div className="rooms-head">
            <strong>Rooms</strong>
            <button onClick={handleCreateRoom}>+New</button>
          </div>
          <ul>
            {rooms.length === 0 && <li className="muted">No rooms yet</li>}
            {rooms.map((r) => (
              <li key={r} className={r === currentRoom ? "active" : ""}>
                <button onClick={() => joinRoom(r)}>{r}</button>
              </li>
            ))}
          </ul>
        </div>

        <div className="presence">
          <strong>Online Users</strong>
          <ul>
            {onlineUsers.map((u) => (
              <li key={u}>
                <button onClick={() => setPrivateTo(u)} className={u === myName ? "self" : ""}>{u}</button>
              </li>
            ))}
          </ul>
          <div className="muted">Click a user to set for private message.</div>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div>{currentRoom ? `Room: ${currentRoom}` : "No room joined"}</div>
          <div className="members">
            <strong>Members:</strong> {roomMembers.join(", ")}
          </div>
        </div>

        <div className="content">
          {renderRoomArea()}

          <div className="panel private">
            <h3>Private Chat</h3>
            <div className="messages private-list">
              {privateMessages.map((m, i) => (
                <div key={i} className={`message ${m.from === myName ? "me" : ""}`}>
                  <div className="meta">
                    <strong>{m.from}</strong> {m.to ? <span className="to">→ {m.to}</span> : ""}{" "}
                    <span className="time">{new Date(m.time).toLocaleTimeString()}</span>
                  </div>
                  <div className="text">{m.text}</div>
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>

            <form className="composer" onSubmit={sendPrivateMessage}>
              <input value={privateTo} onChange={(e) => setPrivateTo(e.target.value)} placeholder="To (username)" />
              <input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Private message..." />
              <button type="submit">Send</button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
