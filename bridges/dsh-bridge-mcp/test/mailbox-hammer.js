'use strict';

// Helper for the concurrency test: sends N messages through the shared mailbox from a separate process.

const path = require('path');
const { Mailbox } = require('../lib/mailbox');

const [home, name, count] = process.argv.slice(2);
const mailbox = new Mailbox({
  home,
  mailboxFile: path.join(home, 'mailbox.json'),
  lockDir: path.join(home, 'mailbox.lock'),
  agent: 'qoder',
});

for (let i = 0; i < Number(count); i++) {
  mailbox.send({
    from: 'dsh',
    to: 'qoder',
    body: `${name}-${i}`,
    client: 'hammer',
    instanceId: `hammer-${name}`,
  });
}
