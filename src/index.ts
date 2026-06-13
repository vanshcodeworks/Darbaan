import path from "path";
import express from "express";
import { env } from "./config/env";
import routes from "./routes";

const app = express();

app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as any).rawBody = buf.toString();
    },
  })
);

app.use("/api", routes);
app.use(express.static(path.join(__dirname, "..", "src", "public")));

app.get("/app*", (_req, res) => {
  res.sendFile(path.join(__dirname, "..", "src", "public", "app", "index.html"));
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "darbaan", version: "1.0.0" });
});

app.listen(env.port, () => {
  console.log(`Darbaan running on port ${env.port}`);
  console.log(`Dashboard: http://localhost:${env.port}`);
});
