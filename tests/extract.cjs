const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// Windows tar reads ZIP directly. Keep a stable install path for upgrade tests.
module.exports = function extract(t, directory) {
    if (!directory) {
        directory = fs.mkdtempSync(path.join(os.tmpdir(), 'lvt-release-'));
        t.after(() => fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3 }));
    } else fs.mkdirSync(directory);
    const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe');
    execFileSync(tar, ['-xf', path.resolve(__dirname, '../extension.zip'), '-C', directory]);
    return directory;
};
