const { spawn } = require('child_process');
const path = require('path');

const root = path.resolve(__dirname, '..');

function run(cmd, args, cwd) {
  return spawn(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: true   // IMPORTANT for Windows
  });
}

console.log('Starting backend...');
run('npm', ['run', 'backend'], root);

console.log('Starting admin...');
run('npm', ['run', 'admin'], root);

console.log('Starting shop...');
run('npm', ['run', 'shop'], root);
