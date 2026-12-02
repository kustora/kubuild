const path = require("path");

module.exports = {
  apps: [
    {
      name: "kubuild-docs",
      cwd: path.resolve(__dirname, "apps/docs"),
      script: "/root/.bun/bin/bun",
      args: "run start",
      interpreter: "none",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "1G",
      env: {
        NODE_ENV: "production",
        PORT: 3030,
      },
    },
  ],
};
