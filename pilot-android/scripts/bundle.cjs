const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');
const Metro = require('metro');

async function main() {
  process.env.NODE_ENV = 'production';
  const root = path.resolve(__dirname, '..');
  const output = path.resolve(process.argv[2] || 'app/build/generated/metro/assets');
  const input = path.resolve(output, '..', 'index.android.js');
  const target = path.join(output, 'index.android.bundle');
  fs.mkdirSync(output, {recursive: true});
  const config = mergeConfig(getDefaultConfig(root), {
    maxWorkers: 2,
    watchFolders: [root],
    useWatchman: false,
  });
  const {code} = await Metro.runBuild(config, {
    entry: process.argv[3] || 'index.js',
    dev: false,
    minify: false,
    platform: 'android',
    sourceMap: false,
  });
  fs.writeFileSync(input, code);

  const compilers = {
    win32: 'win64-bin/hermesc.exe',
    darwin: 'osx-bin/hermesc',
    linux: 'linux64-bin/hermesc',
  };
  if (!compilers[process.platform]) throw new Error('No Hermes compiler for this host');
  const reactNative = path.dirname(require.resolve('react-native/package.json'));
  const hermes = path.join(reactNative, 'sdks', 'hermesc', compilers[process.platform]);
  execFileSync(hermes, ['-O', '-emit-binary', '-out', target, input], {stdio: 'inherit'});
  console.log('Created Hermes release bundle at', target);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
