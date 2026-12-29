import { defineConfig } from "npm-check-updates";

export default defineConfig({
  cooldown: "24h",

  format: ["group"],

  groupFunction: (name, defaultGroup) => {
    if (name === "cheerio") {
      return "When updating Cheerio, align domhandler with the version it uses.";
    }

    return defaultGroup;
  },

  reject: ["domhandler"],

  target: (name) => {
    if (name === "@types/node" || name === "typescript") {
      return "semver";
    }

    return "latest";
  },

  workspaces: true,
});
