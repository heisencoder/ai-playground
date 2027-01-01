# AI Playground

Playground repo for AI vibe-coded projects

This repo is a set of projects that are created by AI engines (usually Claude Code) in a Vibe-coded style. These are typically just prototypes, used for testing different AI code generation techniques.

## Projects

- **[Stock Gift Value Calculator](stock-gift-value/)** - A React web application that calculates the IRS-approved donated value of stock gifts. Features a full-stack Express backend with Yahoo Finance API integration, comprehensive testing, and CI/CD.

- **[Basketball Stats Tracker](basketball/)** - A React web app for tracking player statistics (fouls, points, rebounds, assists) during a basketball game. Deployed as a static site on GitHub Pages.

- **[QR Code Generator](qrcode/)** - A React web app that turns any URL or text into a QR code, live as you type. Deployed as a static site on GitHub Pages.

- **[Probability and Statistics Study Guide](stats-study-guide/)** - A study guide for a college probability and statistics final exam, with definitions, concepts, and practice problems.

- **[GitHub Pages Site](site/)** - The table-of-contents page for the combined GitHub Pages site that hosts the static apps (assembled by `.github/workflows/pages.yml`).

- **[Heisencoder Blog](blog/)** - Blogger to GitHub Pages migration project. Contains documentation, conversion scripts, and two deployable blog versions (minimal and full-featured) with 40 posts from 2007-2012.

- **[Drive Migration (Apps Script)](drive-migrate-apps-script/)** - A Google Sheets-bound Apps Script tool, written in TypeScript, that migrates a My Drive folder into a shared drive with dry runs, restartable progress, and preservation of revision history and comments where Drive allows.

- **[Maze Escape](maze-game/)** - A first-person 3D maze game in TypeScript using a canvas ray caster, with seeded mazes of configurable size. Deployed to GitHub Pages.

- **[Cake Hanoi](hanoi/)** - A Towers of Hanoi game in TypeScript with a layer cake instead of disks, made for a phone in landscape orientation. Deployed to GitHub Pages.

## Organization

Each top-level folder represents a project. Projects are organized by name rather than by programming language.

If you are an AI coding agent creating a new project:
- Create a top-level folder with a descriptive project name (e.g., `my-new-project/`)
- Include a README.md in the project folder describing its purpose and setup
- For GitHub Actions workflows, name the file after the project (e.g., `.github/workflows/my-new-project-ci.yml`)
