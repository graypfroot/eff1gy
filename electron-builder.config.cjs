const config = {
  "appId": "app.eff1gy",
  "productName": "Eff1gy",
  "electronFuses": {
    "runAsNode": false,
    "enableNodeOptionsEnvironmentVariable": false,
    "enableNodeCliInspectArguments": false,
    "enableEmbeddedAsarIntegrityValidation": true,
    "onlyLoadAppFromAsar": true
  },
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
    "artifactName": "Eff1gy-Setup.${ext}",
    "perMachine": false,
    "deleteAppDataOnUninstall": false
  },
  "mac": {
    "target": [
      { "target": "dmg", "arch": ["universal"] }
    ],
    "icon": "build/icon.png",
    "category": "public.app-category.utilities",
    "identity": "-",
    "hardenedRuntime": false
  },
  "dmg": {
    "artifactName": "Eff1gy-mac.${ext}"
  },
  "linux": {
    "target": [
      "AppImage",
      "deb"
    ],
    "icon": "build/icon.png",
    "category": "Utility",
    "synopsis": "Pokemon save editor",
    "maintainer": "graypfroot <368710366+graypfroot@users.noreply.github.com>"
  },
  "appImage": {
    "artifactName": "Eff1gy-linux.${ext}"
  },
  "deb": {
    "artifactName": "Eff1gy-ubuntu.${ext}"
  }
};

if (process.env.GITHUB_REPOSITORY) {
  const [owner, repo] = process.env.GITHUB_REPOSITORY.split("/");
  config.publish = [{ provider: "github", owner, repo, releaseType: "release" }];
}

module.exports = config;
