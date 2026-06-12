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

app.listen(env.port, () => {
  console.log(`Darbaan server running on port ${env.port}`);
});
