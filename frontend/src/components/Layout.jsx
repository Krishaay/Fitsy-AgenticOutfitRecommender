import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import "./layout.css";

const LINKS = [
  { to: "/home", label: "Home" },
  { to: "/upload", label: "Upload" },
  { to: "/wardrobe", label: "Wardrobe" },
  { to: "/history", label: "History" },
];

export default function Layout({ children }) {
  const navigate = useNavigate();
  const [showNavbar, setShowNavbar] = useState(true);
  const lastScrollY = useRef(0);

  // Hide the header while scrolling down, bring it back on the way up
  useEffect(() => {
    const handleScroll = () => {
      const y = window.scrollY;
      setShowNavbar(y < 80 || y < lastScrollY.current);
      lastScrollY.current = y;
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/login");
  };

  return (
    <div className="layout-wrapper">
      <header className={`navbar ${showNavbar ? "" : "navbar--hidden"}`}>
        <Link to="/home" className="logo">Fitsy</Link>

        <nav className="nav-links">
          {LINKS.map(({ to, label }) => (
            <NavLink key={to} to={to}>{label}</NavLink>
          ))}
        </nav>

        <button id="logout-btn" type="button" onClick={handleLogout} className="logout-btn">
          Logout
        </button>
      </header>

      <main className="page-content">{children}</main>
    </div>
  );
}
