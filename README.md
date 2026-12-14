# Superfactory for Claude Code

Superfactory's plugin for [Claude Code](https://code.claude.com) 0.4.31. In any Claude Code session, `/superfactory`
sets the session's folder up in [Superfactory](https://www.npmjs.com/package/superfactory) and opens it in your
browser, without a model turn: the first time it sets Superfactory up on this computer and opens the page where
you create your account, which then lands on the project. In a session that `superfactory-claude` started, a
band above the prompt shows the project's agents at work and what needs you, with an Open Superfactory button,
and a pane lists the running agents.

## Install

In Claude Code:

    /plugin install superfactory --marketplace bunnytech-labs/superfactory-plugin

or from a shell:

    claude plugin marketplace add bunnytech-labs/superfactory-plugin --scope user
    claude plugin install superfactory@superfactory --scope user

It needs Claude Code 2.1.287 or newer (mods), and Superfactory's `superfactory` command, or Node.js or Bun to
fetch it (`npx superfactory@latest`). Installing Superfactory itself adds this plugin to your Claude Code too.
