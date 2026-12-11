import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import swaggerUi from "swagger-ui-express";
import { corsOptions } from "./config/cors";
import { internalRouter } from "./jobs/internal.routes";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { apiRouter } from "./routes";
import openApiSpec from "./docs/openapi.json";

export const app = express();

// swagger-ui-express serves inline <script>/<style> tags, which helmet's default CSP blocks.
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors(corsOptions));
if (process.env.NODE_ENV !== "test") app.use(morgan("dev"));
app.use(express.json());

app.get("/health", (_req, res) => res.json({ status: "ok" }));

app.get("/", (_req, res) => res.redirect("/docs"));
app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiSpec));
app.get("/docs.json", (_req, res) => res.json(openApiSpec));

app.use(internalRouter);
app.use("/api/v1", apiRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
