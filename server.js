const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || "change-this-secret-before-production";
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use(express.static("public"));

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(24) UNIQUE NOT NULL,
      email VARCHAR(255) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      public_id VARCHAR(20) UNIQUE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS communities (
      id SERIAL PRIMARY KEY,
      name VARCHAR(60) NOT NULL,
      description VARCHAR(180) DEFAULT '',
      invite_code VARCHAR(32) UNIQUE NOT NULL,
      owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS community_members (
      community_id INTEGER REFERENCES communities(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      joined_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (community_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      community_id INTEGER REFERENCES communities(id) ON DELETE CASCADE,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      body VARCHAR(2000) NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS friends (
      id SERIAL PRIMARY KEY,
      requester_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      addressee_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      status VARCHAR(12) NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(requester_id, addressee_id),
      CHECK (requester_id <> addressee_id)
    );
    CREATE TABLE IF NOT EXISTS meetings (
      id SERIAL PRIMARY KEY,
      community_id INTEGER REFERENCES communities(id) ON DELETE CASCADE,
      creator_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      title VARCHAR(100) NOT NULL,
      starts_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
}

function makePublicId() {
  return "vtx_" + Math.floor(1000 + Math.random() * 9000);
}
function signToken(user) {
  return jwt.sign({ id: user.id }, SECRET, { expiresIn: "7d" });
}
function setAuth(res, user) {
  res.cookie("ng_session", signToken(user), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}
async function auth(req, res, next) {
  try {
    const token = req.cookies.ng_session;
    if (!token) return res.status(401).json({ error: "Entre na sua conta primeiro." });
    const data = jwt.verify(token, SECRET);
    const result = await pool.query("SELECT id, username, email, public_id FROM users WHERE id=$1", [data.id]);
    if (!result.rows[0]) return res.status(401).json({ error: "Conta não encontrada." });
    req.user = result.rows[0];
    next();
  } catch { res.status(401).json({ error: "Sessão expirada. Entre novamente." }); }
}
function socketUser(socket, next) {
  try {
    const raw = socket.handshake.headers.cookie || "";
    const token = raw.split(";").map(x => x.trim()).find(x => x.startsWith("ng_session="))?.split("=")[1];
    if (!token) return next(new Error("Faça login para entrar na chamada."));
    socket.user = jwt.verify(decodeURIComponent(token), SECRET);
    next();
  } catch { next(new Error("Sessão inválida.")); }
}

app.post("/api/register", async (req, res) => {
  try {
    const { username, email, password } = req.body || {};
    if (!/^[a-zA-Z0-9_]{3,24}$/.test(username || "")) return res.status(400).json({ error: "O usuário precisa ter 3 a 24 caracteres (letras, números ou _)." });
    if (!/^\S+@\S+\.\S+$/.test(email || "")) return res.status(400).json({ error: "Digite um e-mail válido." });
    if (typeof password !== "string" || password.length < 8) return res.status(400).json({ error: "A senha precisa ter pelo menos 8 caracteres." });
    const hash = await bcrypt.hash(password, 12);
    let publicId, exists = true;
    while (exists) {
      publicId = makePublicId();
      exists = (await pool.query("SELECT 1 FROM users WHERE public_id=$1", [publicId])).rowCount > 0;
    }
    const result = await pool.query(
      "INSERT INTO users(username,email,password_hash,public_id) VALUES($1,$2,$3,$4) RETURNING id,username,email,public_id",
      [username, email.toLowerCase(), hash, publicId]
    );
    setAuth(res, result.rows[0]);
    res.json({ user: result.rows[0] });
  } catch (e) {
    if (e.code === "23505") return res.status(409).json({ error: "Esse usuário ou e-mail já está em uso." });
    console.error(e); res.status(500).json({ error: "Não foi possível criar a conta." });
  }
});
app.post("/api/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const result = await pool.query("SELECT * FROM users WHERE email=$1", [(email || "").toLowerCase()]);
    const user = result.rows[0];
    if (!user || !await bcrypt.compare(password || "", user.password_hash)) return res.status(401).json({ error: "E-mail ou senha incorretos." });
    setAuth(res, user);
    res.json({ user: { id: user.id, username: user.username, email: user.email, public_id: user.public_id } });
  } catch (e) { console.error(e); res.status(500).json({ error: "Erro ao entrar." }); }
});
app.post("/api/logout", (req, res) => { res.clearCookie("ng_session"); res.json({ ok: true }); });
app.get("/api/me", auth, (req, res) => res.json({ user: req.user }));

app.get("/api/users/search", auth, async (req, res) => {
  const q = String(req.query.q || "").trim().replace(/^@/, "");
  if (q.length < 2) return res.json({ users: [] });
  const r = await pool.query(
    "SELECT id,username,public_id FROM users WHERE id<>$1 AND (username ILIKE $2 OR public_id ILIKE $2) ORDER BY username LIMIT 10",
    [req.user.id, "%" + q + "%"]
  );
  res.json({ users: r.rows });
});
app.get("/api/friends", auth, async (req, res) => {
  const r = await pool.query(`
    SELECT f.id,f.status,f.requester_id,
      u.id AS user_id,u.username,u.public_id
    FROM friends f
    JOIN users u ON u.id=CASE WHEN f.requester_id=$1 THEN f.addressee_id ELSE f.requester_id END
    WHERE (f.requester_id=$1 OR f.addressee_id=$1)
    ORDER BY f.created_at DESC
  `, [req.user.id]);
  res.json({ friends: r.rows });
});
app.post("/api/friends/request", auth, async (req, res) => {
  const publicId = String(req.body.publicId || "").trim();
  const found = await pool.query("SELECT id FROM users WHERE public_id=$1 OR LOWER(username)=LOWER($1)", [publicId]);
  if (!found.rows[0]) return res.status(404).json({ error: "Usuário não encontrado." });
  const target = found.rows[0].id;
  if (target === req.user.id) return res.status(400).json({ error: "Você não pode adicionar sua própria conta." });
  const existing = await pool.query("SELECT id,status FROM friends WHERE (requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1)", [req.user.id,target]);
  if (existing.rows[0]) return res.status(409).json({ error: existing.rows[0].status === "accepted" ? "Vocês já são amigos." : "Já existe um pedido entre essas contas." });
  await pool.query("INSERT INTO friends(requester_id,addressee_id) VALUES($1,$2)", [req.user.id,target]);
  res.json({ ok: true, message: "Pedido de amizade enviado!" });
});
app.post("/api/friends/:id/accept", auth, async (req, res) => {
  try {
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId < 1) {
      return res.status(400).json({ error: "Pedido de amizade inválido." });
    }
    const found = await pool.query(
      "SELECT id, requester_id, addressee_id, status FROM friends WHERE id=$1 AND (requester_id=$2 OR addressee_id=$2)",
      [requestId, req.user.id]
    );
    const request = found.rows[0];
    if (!request) return res.status(404).json({ error: "Esse pedido não existe mais. Atualize a lista de amigos." });
    if (request.status === "accepted") return res.json({ ok: true, alreadyAccepted: true });
    if (request.addressee_id !== req.user.id) {
      return res.status(403).json({ error: "Somente quem recebeu o pedido pode aceitá-lo." });
    }
    const updated = await pool.query(
      "UPDATE friends SET status='accepted' WHERE id=$1 AND addressee_id=$2 AND status='pending' RETURNING id",
      [requestId, req.user.id]
    );
    if (!updated.rowCount) {
      const check = await pool.query("SELECT status FROM friends WHERE id=$1", [requestId]);
      if (check.rows[0]?.status !== "accepted") {
        return res.status(409).json({ error: "Não foi possível concluir o pedido. Atualize a lista e tente novamente." });
      }
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("Erro ao aceitar pedido de amizade:", error);
    res.status(500).json({ error: "Erro no servidor ao aceitar o pedido. Tente novamente." });
  }
});
app.get("/api/communities", auth, async (req, res) => {
  const r = await pool.query(`
    SELECT c.id,c.name,c.description,c.invite_code,
    (SELECT COUNT(*) FROM community_members cm WHERE cm.community_id=c.id)::int AS members
    FROM communities c JOIN community_members m ON m.community_id=c.id
    WHERE m.user_id=$1 ORDER BY c.created_at DESC`, [req.user.id]);
  res.json({ communities: r.rows });
});
app.post("/api/communities", auth, async (req, res) => {
  const name = (req.body.name || "").trim();
  const description = (req.body.description || "").trim().slice(0,180);
  if (name.length < 2 || name.length > 60) return res.status(400).json({ error: "O nome precisa ter de 2 a 60 caracteres." });
  const code = crypto.randomBytes(8).toString("hex");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const c = (await client.query("INSERT INTO communities(name,description,invite_code,owner_id) VALUES($1,$2,$3,$4) RETURNING *", [name,description,code,req.user.id])).rows[0];
    await client.query("INSERT INTO community_members(community_id,user_id) VALUES($1,$2)", [c.id,req.user.id]);
    await client.query("COMMIT");
    res.json({ community: c });
  } catch(e) { await client.query("ROLLBACK"); res.status(500).json({error:"Não foi possível criar a comunidade."}); }
  finally { client.release(); }
});
app.post("/api/join/:code", auth, async (req, res) => {
  const c = await pool.query("SELECT * FROM communities WHERE invite_code=$1", [req.params.code]);
  if (!c.rows[0]) return res.status(404).json({ error: "Convite não encontrado." });
  await pool.query("INSERT INTO community_members(community_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [c.rows[0].id,req.user.id]);
  res.json({ community: c.rows[0] });
});
app.get("/api/communities/:id/messages", auth, async (req, res) => {
  const member = await pool.query("SELECT 1 FROM community_members WHERE community_id=$1 AND user_id=$2", [req.params.id,req.user.id]);
  if (!member.rowCount) return res.status(403).json({error:"Você não participa dessa comunidade."});
  const r = await pool.query(`SELECT m.id,m.body,m.created_at,u.username,u.public_id
    FROM messages m JOIN users u ON u.id=m.user_id WHERE m.community_id=$1
    ORDER BY m.created_at DESC LIMIT 80`, [req.params.id]);
  res.json({ messages: r.rows.reverse() });
});
app.get("/api/communities/:id/meetings", auth, async (req, res) => {
  const member = await pool.query("SELECT 1 FROM community_members WHERE community_id=$1 AND user_id=$2", [req.params.id,req.user.id]);
  if (!member.rowCount) return res.status(403).json({error:"Acesso negado."});
  const r = await pool.query("SELECT id,title,starts_at FROM meetings WHERE community_id=$1 AND starts_at > NOW() ORDER BY starts_at LIMIT 30", [req.params.id]);
  res.json({ meetings: r.rows });
});
app.post("/api/communities/:id/meetings", auth, async (req, res) => {
  const { title, startsAt } = req.body || {};
  const date = new Date(startsAt);
  if (!title || title.trim().length > 100 || !Number.isFinite(date.getTime()) || date <= new Date()) return res.status(400).json({error:"Informe um título e uma data futura válida."});
  const member = await pool.query("SELECT 1 FROM community_members WHERE community_id=$1 AND user_id=$2", [req.params.id,req.user.id]);
  if (!member.rowCount) return res.status(403).json({error:"Acesso negado."});
  const r = await pool.query("INSERT INTO meetings(community_id,creator_id,title,starts_at) VALUES($1,$2,$3,$4) RETURNING id,title,starts_at", [req.params.id,req.user.id,title.trim(),date.toISOString()]);
  res.json({ meeting: r.rows[0] });
});

io.use(socketUser);
io.on("connection", socket => {
  socket.on("community:join", async communityId => {
    const m = await pool.query("SELECT 1 FROM community_members WHERE community_id=$1 AND user_id=$2", [communityId,socket.user.id]);
    if (m.rowCount) socket.join("community-" + communityId);
  });
  socket.on("chat:send", async ({ communityId, body }) => {
    const text = String(body || "").trim().slice(0,2000);
    if (!text) return;
    const m = await pool.query("SELECT 1 FROM community_members WHERE community_id=$1 AND user_id=$2", [communityId,socket.user.id]);
    if (!m.rowCount) return;
    const r = await pool.query("INSERT INTO messages(community_id,user_id,body) VALUES($1,$2,$3) RETURNING id,body,created_at", [communityId,socket.user.id,text]);
    const u = await pool.query("SELECT username,public_id FROM users WHERE id=$1", [socket.user.id]);
    io.to("community-" + communityId).emit("chat:new", {...r.rows[0], ...u.rows[0]});
  });
  socket.on("call:join", async room => {
    if (typeof room !== "string" || !/^[a-zA-Z0-9_-]{3,64}$/.test(room)) return;
    const peers = [...(io.sockets.adapter.rooms.get("call-" + room) || [])];
    socket.join("call-" + room);
    socket.emit("call:peers", peers.filter(id => id !== socket.id));
    socket.to("call-" + room).emit("call:peer-joined", { id: socket.id, username: "Participante" });
  });
  socket.on("call:signal", ({ to, signal }) => {
    if (typeof to === "string") io.to(to).emit("call:signal", { from: socket.id, signal });
  });
  socket.on("call:leave", room => {
    socket.leave("call-" + room);
    socket.to("call-" + room).emit("call:peer-left", socket.id);
  });
  socket.on("disconnecting", () => {
    for (const room of socket.rooms) if (room.startsWith("call-")) socket.to(room).emit("call:peer-left", socket.id);
  });
});

initDb().then(() => server.listen(PORT, () => console.log("NG Call rodando na porta " + PORT)))
  .catch(err => { console.error("Falha ao iniciar banco:", err); process.exit(1); });
