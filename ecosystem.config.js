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
      // Local PostgreSQL over the Unix socket in /tmp (no password; not reachable from the network).
      DATABASE_URL: 'postgresql://recipe_planner@%2Ftmp/recipe_planner',
      // SETUP_CODE: 'choose-your-own-code',
    },
  }],
};
