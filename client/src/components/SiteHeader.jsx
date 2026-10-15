import { useEffect, useState } from "react";
import { FiArrowUpRight, FiMessageCircle } from "react-icons/fi";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const SiteHeader = () => {
  const { user, isLogin } = useAuth();
  const navigate = useNavigate();
  const [selectedTheme, setSelectedTheme] = useState("light");

  useEffect(() => {
    const savedTheme = localStorage.getItem("mingoTheme") || "light";
    document.documentElement.setAttribute("data-theme", savedTheme);
    setSelectedTheme(savedTheme);
  }, []);

  const changeTheme = (event) => {
    const theme = event.target.value;
    setSelectedTheme(theme);
    localStorage.setItem("mingoTheme", theme);
    document.documentElement.setAttribute("data-theme", theme);
  };

  return <header className="site-header">
    <button className="site-brand" onClick={() => navigate("/")} aria-label="Mingo home"><span className="site-brand-mark">m<i>✳</i></span><span><strong>mingo</strong><small>a little closer, always</small></span></button>
    <nav className="site-header-actions" aria-label="Main navigation">
      <select aria-label="Color theme" className="site-theme-select" value={selectedTheme} onChange={changeTheme}><option value="light">Soft light</option><option value="dark">Dark</option><option value="black">Black</option><option value="spotify">Spotify</option><option value="claude">Claude</option><option value="corporate">Corporate</option><option value="ghibli">Ghibli</option><option value="halloween">Halloween</option></select>
      {isLogin ? <><button className="site-nav-link" onClick={() => navigate("/chat")}><FiMessageCircle/> My chats</button><button className="site-user-chip" onClick={() => navigate("/dashboard")}><span>{user?.fullName?.slice(0, 1) || "♡"}</span>{user?.fullName?.split(" ")[0] || "My profile"}</button></> : <><button className="site-nav-link" onClick={() => navigate("/login")}>Log in</button><button className="site-signup" onClick={() => navigate("/register")}>Make your space <FiArrowUpRight/></button></>}
    </nav>
  </header>;
};

export default SiteHeader;
