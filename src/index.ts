import { app } from "./app";
import { env } from "./config/env";

app.listen(env.port, () => {
  console.log(`personal-budgeting-api listening on port ${env.port}`);
});
