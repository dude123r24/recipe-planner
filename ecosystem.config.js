// pm2:  pm2 start ecosystem.config.js && pm2 save
module.exports = {
  apps: [{
    name: 'recipe-planner',
    script: 'server.js',
    cwd: __dirname,
    env: {
      PORT: 8080,
      HOST: '127.0.0.1',
      TRUST_PROXY: '1',
      PUBLIC_URL: 'https://recipe.as-ir.fun',
      DATA_DIR: __dirname + '/data',
      // SETUP_CODE: 'choose-your-own-code',
    },
  }],
};
