/**
 * The demo repo's files for the editor's mock mode (NEXT_PUBLIC_USE_MOCKS=1): what GitHub has
 * (`committed`), and, for the two files with drafts in the fixtures, what the live draft holds
 * (`draft`), so the gutter's change marks and the Changes list have something to show.
 */

const SERVER_COMMITTED = `import express from "express";
import { pool } from "./src/db.js";
import { orders } from "./src/routes/orders.js";

const app = express();
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Hello from the demo shop");
});

app.use("/orders", orders);

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  console.log(\`Listening on port \${port}\`);
});
`;

const SERVER_DRAFT = `import express from "express";
import { pool } from "./src/db.js";
import { orders } from "./src/routes/orders.js";

const app = express();
app.use(express.json());

app.get("/", (req, res) => {
  res.send("Hello from Lift");
});

// Lift checks this before it sends traffic to a new deployment.
app.get("/health", async (req, res) => {
  await pool.query("select 1");
  res.json({ ok: true });
});

app.use("/orders", orders);

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  console.log(\`Listening on port \${port}\`);
});
`;

const ORDERS_COMMITTED = `import { Router } from "express";
import { pool } from "../db.js";

export const orders = Router();

orders.get("/", async (req, res) => {
  const { rows } = await pool.query("select * from orders order by created_at desc");
  res.json(rows);
});

orders.post("/", async (req, res) => {
  const { item, quantity } = req.body;
  const { rows } = await pool.query(
    "insert into orders (item, quantity) values ($1, $2) returning *",
    [item, quantity],
  );
  res.status(201).json(rows[0]);
});
`;

const ORDERS_DRAFT = `import { Router } from "express";
import { pool } from "../db.js";

export const orders = Router();

// Newest first, 50 at a time.
orders.get("/", async (req, res) => {
  const limit = Math.min(Number(req.query.limit ?? 50), 100);
  const { rows } = await pool.query(
    "select * from orders order by created_at desc limit $1",
    [limit],
  );
  res.json(rows);
});

orders.post("/", async (req, res) => {
  const { item, quantity } = req.body;
  if (!item || !(quantity > 0)) {
    return res.status(400).json({ error: "item and a positive quantity are required" });
  }
  const { rows } = await pool.query(
    "insert into orders (item, quantity) values ($1, $2) returning *",
    [item, quantity],
  );
  res.status(201).json(rows[0]);
});
`;

export const EDITOR_SAMPLES: Record<string, { committed: string; draft?: string }> = {
  "server.js": { committed: SERVER_COMMITTED, draft: SERVER_DRAFT },
  "src/routes/orders.js": { committed: ORDERS_COMMITTED, draft: ORDERS_DRAFT },
  "src/db.js": {
    committed: `import pg from "pg";

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
});
`,
  },
  "package.json": {
    committed: `{
  "name": "demo-shop-api",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "start": "node server.js",
    "dev": "node --watch server.js"
  },
  "dependencies": {
    "express": "^5.1.0",
    "pg": "^8.13.0"
  }
}
`,
  },
  "README.md": {
    committed: `# Demo shop API

A small Express API with Postgres, deployed with Lift.

## Run it

\`\`\`sh
npm install
DATABASE_URL=postgres://localhost/shop npm run dev
\`\`\`

## Routes

- \`GET /\`: a greeting
- \`GET /orders\`: the newest orders
- \`POST /orders\`: create one, with \`{ "item": "mug", "quantity": 2 }\`
`,
  },
  ".env.example": {
    committed: `DATABASE_URL=postgres://user:password@localhost:5432/shop
PORT=3000
`,
  },
};

/** The text GitHub has for a path, or a short stand-in for files the demo doesn't spell out. */
export function committedText(path: string): string {
  return EDITOR_SAMPLES[path]?.committed ?? `// ${path}\n`;
}

/** The live draft's text: the fixture's draft where there is one, otherwise what GitHub has. */
export function draftText(path: string): string {
  return EDITOR_SAMPLES[path]?.draft ?? committedText(path);
}
