import { useCallback, useEffect, useRef, useState } from "react";
import { FiBookOpen, FiExternalLink, FiHeadphones, FiHeart, FiMessageCircle, FiMusic, FiPlus, FiSend, FiYoutube } from "react-icons/fi";
import api from "../config/api";
import socketAPI from "../config/webSocket";
import toast from "react-hot-toast";

const getVideoId = (raw = "") => {
  try {
    const url = new URL(raw.trim());
    if (url.hostname.includes("youtu.be")) return url.pathname.slice(1).split("/")[0];
    if (url.searchParams.get("v")) return url.searchParams.get("v");
    const match = url.pathname.match(/\/(?:embed|shorts|live)\/([^/?]+)/);
    return match?.[1] || "";
  } catch { return /^[\w-]{11}$/.test(raw.trim()) ? raw.trim() : ""; }
};
const themes = ["peach", "lavender", "ocean", "sunset"];

function Reels() {
  const [items, setItems] = useState(["M7lc1UVf-VE", "dQw4w9WgXcQ", "9bZkp7q19f0"]);
  const [link, setLink] = useState("");
  const add = (event) => {
    event.preventDefault();
    const id = getVideoId(link);
    if (!id) return toast.error("Paste a YouTube video or Shorts link.");
    setItems((current) => [id, ...current.filter((item) => item !== id)]);
    setLink("");
  };
  return <div className="feature-page reels-page"><div className="feature-heading"><span className="feature-icon"><FiYoutube /></span><div><span className="eyebrow">A LITTLE SCROLL BREAK</span><h2>Reels</h2><p>Scroll vertically through YouTube clips. Add a video or Shorts link you both like.</p></div></div><form className="feature-link-form" onSubmit={add}><FiYoutube /><input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste a YouTube or Shorts link…"/><button><FiPlus/> Add</button></form><div className="reel-feed">{items.map((id, index) => <article className="reel-card" key={id}><iframe src={`https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0`} title={`YouTube reel ${index + 1}`} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /><div className="reel-caption"><strong>From YouTube</strong><span>Use the video controls to play, pause, or open on YouTube.</span></div></article>)}</div><p className="feature-footnote">Videos are hosted by YouTube. Sign in to YouTube there for your own recommendations.</p></div>;
}

function Study({ user }) {
  const key = `mingo-notes-${user?._id || "guest"}`;
  const [notes, setNotes] = useState(() => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } });
  const [chat, setChat] = useState([{ role: "assistant", content: "Hi! I can explain a topic, make revision notes, or quiz you. What are you studying?" }]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [aiAvailable, setAiAvailable] = useState(null);
  useEffect(() => { localStorage.setItem(key, JSON.stringify(notes)); }, [key, notes]);
  useEffect(() => { api.get("/study/status").then(({ data }) => setAiAvailable(Boolean(data.data?.enabled))).catch(() => setAiAvailable(null)); }, []);
  const ask = async (event) => {
    event.preventDefault();
    const question = draft.trim(); if (!question || busy) return;
    const history = chat.slice(-8);
    setChat((list) => [...list, { role: "user", content: question }]); setDraft(""); setBusy(true);
    try { const { data } = await api.post("/study/ask", { question, history }); setChat((list) => [...list, { role: "assistant", content: data.data.answer }]); }
    catch (error) { const message = error.response?.data?.message || "Couldn't reach Study Buddy. Try again."; toast.error(message); setChat((list) => [...list, { role: "assistant", content: message }]); }
    finally { setBusy(false); }
  };
  const saveNote = () => { if (!noteDraft.trim()) return; setNotes((list) => [{ id: crypto.randomUUID(), text: noteDraft.trim(), date: new Date().toLocaleDateString() }, ...list]); setNoteDraft(""); };
  return <div className="feature-page study-page"><div className="feature-heading"><span className="feature-icon"><FiBookOpen /></span><div><span className="eyebrow">YOUR STUDY CORNER</span><h2>Study Buddy & Notes</h2><p>Ask for simple explanations, revision help, or a quick quiz. Notes save in this browser.</p></div></div>{aiAvailable === false && <div className="ai-setup-banner"><div><strong>One quick setup step to turn on Study Buddy</strong><span>Add your OpenAI API key to the server’s Render environment. Keep the key private; don’t paste it into chat or the app.</span></div><a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">Get API key ↗</a></div>}{aiAvailable === true && <div className="ai-ready-banner">Study Buddy is connected. Ask away ✨</div>}<div className="study-layout"><section className="study-chat"><div className="study-chat-title"><FiMessageCircle/> Study Buddy <span>AI</span></div><div className="study-messages">{chat.map((item, index) => <div key={index} className={`study-message ${item.role}`}>{item.content}</div>)}{busy && <div className="study-message assistant">Thinking…</div>}</div><form className="study-compose" onSubmit={ask}><input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask about a topic…" maxLength={4000}/><button disabled={busy || !draft.trim()}><FiSend/></button></form></section><section className="notes-panel"><div className="study-chat-title"><FiBookOpen/> My notes <span>{notes.length}</span></div><textarea value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} placeholder="Write or paste a note to keep…" maxLength={5000}/><button className="feature-primary" onClick={saveNote}><FiPlus/> Save note</button><div className="saved-notes">{notes.map((note) => <article key={note.id}><time>{note.date}</time><p>{note.text}</p><button onClick={() => setNotes((list) => list.filter((item) => item.id !== note.id))}>Delete</button></article>)}</div></section></div><p className="feature-footnote">AI responses can be wrong; check important facts with your study material.</p></div>;
}

function Stories({ user, selected }) {
  const [stories, setStories] = useState([]);
  const [text, setText] = useState(""); const [musicUrl, setMusicUrl] = useState(""); const [theme, setTheme] = useState("peach"); const [busy, setBusy] = useState(false); const [active, setActive] = useState(null);
  const load = () => api.get("/stories").then(({ data }) => setStories(data.data || [])).catch(() => toast.error("Couldn't load stories."));
  useEffect(() => { load(); }, []);
  const post = async (event) => { event.preventDefault(); if (!text.trim() || busy) return; setBusy(true); try { await api.post("/stories", { text, musicUrl, theme, shareWith: selected?._id }); setText(""); setMusicUrl(""); await load(); toast.success("Your story is up for 24 hours."); } catch (error) { toast.error(error.response?.data?.message || "Couldn't post the story."); } finally { setBusy(false); } };
  const musicId = getVideoId(active?.musicUrl);
  return <div className="feature-page stories-page"><div className="feature-heading"><span className="feature-icon"><FiHeart /></span><div><span className="eyebrow">LITTLE MOMENTS</span><h2>Stories</h2><p>Share a thought with {selected?.fullName || "your partner"}. Stories disappear after 24 hours.</p></div></div><form className={`story-create story-theme-${theme}`} onSubmit={post}><textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="What moment do you want to share?" maxLength={500}/><div className="story-create-bottom"><div className="story-themes">{themes.map((color) => <button type="button" key={color} aria-label={`${color} story theme`} className={`theme-dot ${color} ${theme === color ? "chosen" : ""}`} onClick={() => setTheme(color)}/>)}</div><button className="feature-primary" disabled={busy || !text.trim() || !selected}><FiPlus/> Share story</button></div><label className="story-music"><FiMusic/><input value={musicUrl} onChange={(e) => setMusicUrl(e.target.value)} placeholder="Add optional YouTube/Spotify music link"/></label></form><div className="story-list">{stories.map((story) => <button className={`story-tile story-theme-${story.theme}`} key={story._id} onClick={() => setActive(story)}><span className="story-avatar">{story.userId?.avatar ? <img src={story.userId.avatar} alt=""/> : story.userId?.fullName?.slice(0,1)}</span><strong>{story.userId?._id === user?._id ? "Your story" : story.userId?.fullName || "Mingo friend"}</strong><p>{story.text}</p>{story.musicUrl && <small><FiMusic/> Music added</small>}<time>{new Date(story.createdAt).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})}</time></button>)}</div>{active && <div className="story-viewer" onClick={() => setActive(null)}><button className="story-close">×</button><article className={`story-view-card story-theme-${active.theme}`} onClick={(e) => e.stopPropagation()}><strong>{active.userId?.fullName || "Your friend"}</strong><p>{active.text}</p>{active.musicUrl && <a href={active.musicUrl} target="_blank" rel="noreferrer"><FiMusic/> Open story music <FiExternalLink/></a>}{musicId && <iframe src={`https://www.youtube-nocookie.com/embed/${musicId}?autoplay=1`} title="Story music" allow="autoplay; encrypted-media"/>}</article></div>}</div>;
}

function MusicRoom({ contacts, user, selected }) {
  const peer = selected || contacts[0];
  const [url, setUrl] = useState(""); const [videoId, setVideoId] = useState(""); const [status, setStatus] = useState("Share a YouTube track to start listening together.");
  const mountRef = useRef(null); const playerRef = useRef(null); const pendingRef = useRef(null); const suppressSyncRef = useRef(false); const peerRef = useRef(peer); const applyRef = useRef(null);
  useEffect(() => { peerRef.current = peer; }, [peer]);
  const apply = useCallback((event) => {
    if (event.videoId && event.videoId !== videoId) { pendingRef.current = event; setVideoId(event.videoId); setUrl(`https://youtu.be/${event.videoId}`); return; }
    suppressSyncRef.current = true; window.setTimeout(() => { suppressSyncRef.current = false; }, 1200);
    if (event.action === "play") { playerRef.current?.seekTo?.(event.time || 0, true); playerRef.current?.playVideo?.(); }
    if (event.action === "pause") playerRef.current?.pauseVideo?.();
  }, [videoId]);
  useEffect(() => { applyRef.current = apply; }, [apply]);
  useEffect(() => {
    if (!videoId) return undefined;
    let cancelled = false;
    const create = () => {
      if (cancelled || !window.YT?.Player || !mountRef.current) return;
      playerRef.current?.destroy();
      playerRef.current = new window.YT.Player(mountRef.current, { videoId, playerVars: { playsinline: 1, origin: window.location.origin }, events: { onReady: () => { setStatus("Player ready. Start playback and your partner will sync."); const pending = pendingRef.current; if (pending?.videoId === videoId) { pendingRef.current = null; applyRef.current?.(pending); } }, onStateChange: ({ data }) => { const action = data === 1 ? "play" : data === 2 ? "pause" : null; if (action && !suppressSyncRef.current && peerRef.current?._id) socketAPI.emit("music:sync", { to: String(peerRef.current._id), action, videoId, time: playerRef.current?.getCurrentTime?.() || 0 }); } } });
    };
    if (window.YT?.Player) create(); else {
      const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { previous?.(); create(); };
      if (!existing) { const script = document.createElement("script"); script.src = "https://www.youtube.com/iframe_api"; document.head.appendChild(script); }
    }
    return () => { cancelled = true; playerRef.current?.destroy(); playerRef.current = null; };
  }, [videoId]);
  useEffect(() => { const receive = (event) => { if (String(event.from) !== String(user?._id)) { setStatus("Your partner is controlling the shared player."); applyRef.current?.(event); } }; socketAPI.on("music:sync", receive); return () => socketAPI.off("music:sync", receive); }, [user?._id]);
  const load = (event) => { event.preventDefault(); const id = getVideoId(url); if (!id) return toast.error("Paste a valid YouTube video link."); setVideoId(id); setStatus("Loading shared music…"); if (peer?._id) socketAPI.emit("music:sync", { to: String(peer._id), action: "load", videoId: id }); };
  const sendControl = (action) => { if (!playerRef.current || !videoId) return; const time = playerRef.current.getCurrentTime?.() || 0; apply({ action, time, videoId }); if (peer?._id) socketAPI.emit("music:sync", { to: String(peer._id), action, time, videoId }); };
  return <div className="feature-page music-page"><div className="feature-heading"><span className="feature-icon"><FiHeadphones /></span><div><span className="eyebrow">SAME SONG, DIFFERENT PLACES</span><h2>Listen together</h2><p>Share a YouTube track and send play or pause changes to your partner.</p></div></div><form className="feature-link-form" onSubmit={load}><FiYoutube/><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a YouTube music/video link…"/><button><FiMusic/> Share</button></form>{!peer && <div className="feature-alert">Your partner needs to register before you can share a listening room.</div>}<div className="music-player-shell"><div ref={mountRef} className="shared-player"/><div className="music-player-controls"><button onClick={() => sendControl("play")} disabled={!videoId}>▶ Play for both</button><button onClick={() => sendControl("pause")} disabled={!videoId}>Ⅱ Pause for both</button></div></div><div className="music-status"><FiMusic/>{status}</div><p className="feature-footnote">YouTube playback may have a small sync delay. Spotify links can open externally, but Spotify does not allow web apps to remote-control another listener’s playback without their account authorization.</p></div>;
}

export default function FeatureHub({ tab, user, contacts, selected }) {
  if (tab === "reels") return <Reels/>;
  if (tab === "study") return <Study user={user}/>;
  if (tab === "stories") return <Stories user={user} selected={selected}/>;
  return <MusicRoom contacts={contacts} user={user} selected={selected}/>;
}
