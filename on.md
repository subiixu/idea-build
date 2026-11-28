# Turn on Idea Build

Goal: the project has a short summary Idea Build can read, a note that keeps it up to date, and a record of what was touched.

Idea Build turns a rough idea into a brief for Nayo. It never reads the code; it reads only the summary written here.

1. Write `.araniko/plugins/idea-build/project.md`, at most 40 lines:
   - What the app is.
   - Its main screens or areas.
   - Its stack in one line.
   - Anything risky to change (money, sign-in, stored data).
2. Add this line to the agent notes, between `<!-- plugin:idea-build -->` and `<!-- /plugin:idea-build -->` markers:

   ```
   When a merge adds, removes or renames a main screen or area, update `.araniko/plugins/idea-build/project.md`.
   ```

3. Record the touched files in `.araniko/plugins/idea-build.md`.

Done when both files exist and the note is in place.
