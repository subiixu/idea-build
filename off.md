# Turn off Idea Build

Goal: the note and the files Idea Build added are gone, and the project still builds.

1. Remove the note between `<!-- plugin:idea-build -->` and `<!-- /plugin:idea-build -->` in the agent notes, markers included.
2. Delete `.araniko/plugins/idea-build/`.
3. Leave briefs already sent alone. They're Nayo's.
4. Delete `.araniko/plugins/idea-build.md`.

Done when the note and both files are gone and the project still builds.
