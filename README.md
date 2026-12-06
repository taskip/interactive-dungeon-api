# Interactive Dungeon API

This is the WSL service checkout for **The Dungeon**, an independently hosted single-player adventure world. The planned service uses TypeScript, Docker and SQLite. The Windows Godot client owns the XR presentation. The service owns rules, inventory, dice, encounter facts and durable adventure state. A later Game Master can propose actions and narrate committed results.

## Initial scope

Start with M0–M2 from the technical plan. Identify the world-travel and presentation interfaces that are actually reusable, prove a school-to-guild round trip with a mock gateway, and complete one deterministic guard encounter with save and resume. Establish both the gateway and the headless encounter without a model dependency. Keep the six-room VR adventure, AI Game Master, and tutorial on the roadmap for later shaping.

## Source documents

- [Technical implementation plan](docs/sources/dungeon-adventure-plan.md) contains the kickoff, milestones and acceptance criteria.
- [The Dungeon — an AI-directed adventure world](docs/sources/the-dungeon-ai-directed-adventure-world.docx) is the original concept brief.

Both files are snapshots from the Windows source folder at `E:\code\interactive-dungeon`. Factory also makes them available from the project's Artifacts page. The current checkout contains planning documents. The Factory verification command checks that the sources are present and that the Word document is a valid archive.
