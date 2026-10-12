import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FiSearch, FiPlus, FiSend, FiPaperclip, FiSmile, FiMoreVertical, FiPhone, FiVideo, FiMessageCircle, FiLogOut } from "react-icons/fi";
import { useAuth } from "../context/AuthContext";
import api, { backendUrl } from "../config/api";
import socketAPI from "../config/webSocket";
import toast from "react-hot-toast";

const initials = (name = "?") => name.split(" ").map((part) => part[0]).slice(0, 2).join("").toUpperCase();
const palette = ["#e9b4a8", "#a9c4b8", "#c5b3d8", "#e7cf9d", "#9eb9d0"];
const stamp = (date) => date ? new Date(date).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";

export default function Chat() {
  const navigate = useNavigate();
  const { user, setUser, setIsLogin } = useAuth();
  const [contacts, setContacts] = useState([]);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [mobileList, setMobileList] = useState(true);
  const scrollRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!user) { navigate("/login"); return undefined; }
    api.get("/user/allusers").then(({ data }) => {
      const people = data.data || [];
      setContacts(people);
      if (people.length) setSelected((current) => current || people[0]);
    }).catch((error) => toast.error(error.response?.data?.message || "Couldn't reach the server. Check your connection and try again."))
      .finally(() => setLoading(false));
    socketAPI.emit("OmBhramyaNamah", user._id);
    return () => socketAPI.emit("OmNamahShivay", user._id);
  }, [user, navigate]);

  useEffect(() => {
    if (!selected?._id) return undefined;
    let active = true;
    api.get(`/user/get-messages/${selected._id}`).then(({ data }) => { if (active) setMessages(data.data || []); })
      .catch(() => toast.error("Couldn't load this conversation."));
    const receive = (message) => {
      if ([String(message.senderId), String(message.receiverId)].includes(String(selected._id)) &&
          [String(message.senderId), String(message.receiverId)].includes(String(user?._id))) {
        setMessages((current) => current.some((item) => String(item._id) === String(message._id)) ? current : [...current, message]);
      }
      setContacts((people) => [...people].sort((a, b) => (String(a._id) === String(message.senderId) ? -1 : 0) - (String(b._id) === String(message.senderId) ? -1 : 0)));
    };
    socketAPI.on("receive", receive);
    return () => { active = false; socketAPI.off("receive", receive); };
  }, [selected, user?._id]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages]);
  const visibleContacts = useMemo(() => contacts.filter((person) => person.fullName?.toLowerCase().includes(query.toLowerCase()) || person.email?.toLowerCase().includes(query.toLowerCase())), [contacts, query]);

  const sendMessage = async (event) => {
    event?.preventDefault();
    if (!draft.trim() || !selected || sending) return;
    setSending(true);
    try {
      const { data } = await api.post("/user/send-message", { receiverID: selected._id, message: draft.trim() });
      const saved = data.data;
      setMessages((current) => [...current, saved]);
      if (socketAPI.connected) socketAPI.emit("send", saved);
      setDraft("");
    } catch (error) { toast.error(error.response?.data?.message || "Message couldn't be sent."); }
    finally { setSending(false); }
  };

  const sendMedia = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !selected) return;
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) return toast.error("Choose an image or video.");
    const form = new FormData(); form.append("media", file); form.append("receiverID", selected._id);
    try {
      const { data } = await api.post("/user/send-media", form, { headers: { "Content-Type": "multipart/form-data" } });
      setMessages((current) => [...current, data.data]);
      if (socketAPI.connected) socketAPI.emit("send", data.data);
    } catch (error) { toast.error(error.response?.data?.message || "Media couldn't be sent."); }
  };

  const logout = () => { sessionStorage.removeItem("AppUser"); setUser(null); setIsLogin(false); navigate("/login"); };

  return <main className="messenger-shell">
    <aside className={`people-panel ${!mobileList ? "mobile-hidden" : ""}`}>
      <div className="brand-row"><div className="brand-mark">m<span>✦</span></div><div><div className="brand-name">mingo</div><div className="brand-tagline">a little closer, always</div></div><button className="icon-button logout-button" onClick={logout} title="Sign out"><FiLogOut /></button></div>
      <div className="profile-strip"><div className="avatar avatar-self">{initials(user?.fullName)}</div><div className="profile-copy"><strong>{user?.fullName || "Your profile"}</strong><span><i className="online-dot" /> Your space, your people</span></div><button className="icon-button" title="More"><FiMoreVertical /></button></div>
      <div className="list-heading"><div><span className="eyebrow">YOUR CIRCLE</span><h1>Messages <span>{contacts.length}</span></h1></div><button className="new-chat" onClick={() => document.querySelector(".search-input")?.focus()} title="Find someone"><FiPlus /></button></div>
      <label className="search-box"><FiSearch /><input className="search-input" placeholder="Search people..." value={query} onChange={(event) => setQuery(event.target.value)} /><kbd>⌘ K</kbd></label>
      <div className="chat-list">{loading ? <div className="list-empty">Finding your people…</div> : visibleContacts.length ? visibleContacts.map((person, index) => {
        const active = String(selected?._id) === String(person._id);
        const last = person.lastMessage;
        return <button className={`person-row ${active ? "person-active" : ""}`} key={person._id} onClick={() => { setSelected(person); setMobileList(false); }}>
          <div className="avatar person-avatar" style={{ "--avatar-color": palette[index % palette.length] }}>{person.avatar ? <img src={person.avatar} alt="" /> : initials(person.fullName)}</div>
          <div className="person-copy"><div className="person-name-line"><strong>{person.fullName}</strong><time>{stamp(last?.createdAt)}</time></div><div className="person-preview">{last?.message || "Say hello and start a conversation ✨"}</div></div>
          {person.online && <i className="person-online" />}
        </button>;
      }) : <div className="list-empty">{contacts.length ? "No one by that name." : "No other members yet. Invite your partner to register and they’ll appear here."}</div>}</div>
      <div className="sidebar-note"><div className="note-icon">♡</div><div><strong>Your favorite people</strong><span>All the little moments, in one place.</span></div></div>
      <div className="sidebar-footer"><span>MADE FOR YOUR EVERYDAY</span><span>♡ &nbsp; mingo</span></div>
    </aside>

    <section className={`conversation-panel ${mobileList ? "mobile-hidden" : ""}`}>
      {selected ? <>
        <header className="conversation-header"><button className="back-button" onClick={() => setMobileList(true)}>‹</button><div className="avatar header-avatar" style={{ "--avatar-color": palette[Math.max(0, contacts.indexOf(selected)) % palette.length] }}>{initials(selected.fullName)}</div><div className="header-person"><strong>{selected.fullName}</strong><span><i className="online-dot" /> here for a good chat</span></div><div className="header-actions"><button className="icon-button" title="Voice call"><FiPhone /></button><button className="icon-button" title="Video call"><FiVideo /></button><span className="header-divider" /><button className="icon-button" title="Conversation options"><FiMoreVertical /></button></div></header>
        <div className="conversation-scroll" ref={scrollRef}>
          <div className="chat-date"><span /> <small>YOUR LITTLE CORNER OF THE INTERNET</small> <span /></div>
          <div className="welcome-card"><div className="welcome-sparkle">✳</div><div className="welcome-title">A good day to say hi.</div><p>This is the beginning of your story with {selected.fullName.split(" ")[0]}.</p><div className="welcome-reaction">♡ &nbsp; make it a lovely one</div></div>
          {messages.map((message, index) => {
            const own = String(message.senderId?._id || message.senderId) === String(user?._id);
            const mediaUrl = message.mediaUrl ? `${backendUrl}${message.mediaUrl}` : "";
            return <div className={`message-line ${own ? "message-own" : "message-theirs"}`} key={message._id || `${message.createdAt}-${index}`}><div className={`message-bubble ${own ? "bubble-own" : "bubble-theirs"}`}>
              {message.mediaType?.startsWith("image") && <a href={mediaUrl} target="_blank" rel="noreferrer"><img className="message-image" src={mediaUrl} alt={message.fileName || "Shared photo"} /></a>}
              {message.mediaType?.startsWith("video") && <video className="message-video" src={mediaUrl} controls />}
              {message.message && <div>{message.message}</div>}
              <time>{stamp(message.createdAt || message.updatedAt)} {own && <span className="read-ticks">✓✓</span>}</time>
            </div></div>;
          })}
        </div>
        <div className="composer-wrap"><div className="composer-hint"><span>♡</span> Tell them something nice today.</div><form className="composer" onSubmit={sendMessage}><button className="composer-tool" type="button" onClick={() => fileRef.current?.click()} title="Share photo or video"><FiPaperclip /></button><input ref={fileRef} type="file" accept="image/*,video/*" hidden onChange={sendMedia} /><input className="message-input" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={`Message ${selected.fullName.split(" ")[0]}...`} /><button className="composer-tool emoji-button" type="button" title="A little joy" onClick={() => setDraft((text) => `${text}♡`)}><FiSmile /></button><button className="send-button" disabled={!draft.trim() || sending} type="submit"><FiSend /><span>Send</span></button></form><div className="composer-footnote">Press <kbd>Enter</kbd> to send <span>·</span> Messages are just between you two</div></div>
      </> : <div className="empty-conversation"><div className="empty-heart">♡</div><h2>Your people, your place.</h2><p>Pick a conversation on the left and let the good chats begin.</p><div className="empty-badge"><FiMessageCircle /> a little closer, always</div></div>}
    </section>
    <div className="mobile-backdrop" onClick={() => setMobileList(false)} />
  </main>;
}
