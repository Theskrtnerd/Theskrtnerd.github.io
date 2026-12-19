"use client";

import { useState } from "react";

export default function Login() {
  const [error, setError] = useState("");
  return (
    <form method="post" className="mx-auto max-w-sm py-24" onSubmit={async event => {
      event.preventDefault();
      const password = new FormData(event.currentTarget).get("password");
      const response = await fetch("/api/atlas/access/", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      }).catch(() => null);
      if (!response?.ok) return setError(response?.status === 401 ? "incorrect password" : "access unavailable");
      const track = new URLSearchParams(location.search).get("track") || "";
      location.replace(/^[a-z0-9-]+$/.test(track) ? `/practice/${track}/` : "/practice/");
    }}>
      <h1 className="font-serif text-5xl">practice</h1>
      <label>atlas password<input type="password" name="password" required autoComplete="current-password" /></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary mt-5">sign in</button>
    </form>
  );
}
