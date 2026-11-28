# Idea Build

**Say it however it comes out.**

Idea Build turns a rough idea into a clear brief for Nayo. Write the idea the way it's in your head, answer three or four short questions about it (or let Nayo decide any of them), and Idea Build writes the brief: the goal, the steps, what done looks like and what not to touch, with your own words kept at the end. You read it, edit it if you like, and send it.

It opens as a tab in each project. Your idea, your answers and any edits to the brief are kept as you go, so closing the tab loses nothing.

For the questions and the brief it uses your project's agent account for a few short asks to a small, fast model. It never reads your code itself: it reads only a short summary of the project that Nayo writes when you turn it on.

Turning it on writes `.araniko/plugins/idea-build/project.md` (that summary), one marked line in the agent notes, and `.araniko/plugins/idea-build.md`. Turning it off removes all three. Briefs you already sent stay with Nayo.
