const config = {
  "appId": "app.eff1gy",
  "productName": "Eff1gy",
  "directories": {
    "output": "release",
    "buildResources": "build"
  },
  "files": [
    "dist/**",
    "electron/**",
    "build/icon.png",
    "package.json"
  ],
  "win": {
    "target": [
      "nsis"
    ],
    "icon": "build/icon.png"
  },
  "nsis": {
    "oneClick": true,
    "artifactName": "Eff1gy-Setup-${version}.${ext}",
    "perMachine": false,
    "deleteAppDataOnUninstall": false
  }
};

if (process.env.GITHUB_REPOSITORY) {
  const [owner, repo] = process.env.GITHUB_REPOSITORY.split("/");
  config.publish = [{ provider: "github", owner, repo, releaseType: "release" }];
}

module.exports = config;
