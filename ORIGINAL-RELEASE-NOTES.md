# Python Agent Pro 2.1.0

Local autonomous Python coding agent for VS Code and llama.cpp.

## 2.1.0
- Anti-loop supervisor blocks identical repeated tool actions.
- Identical Python commands cannot rerun without an intervening project mutation.
- `python -m module` GUI runs are detected and backgrounded after ~5 seconds just like direct `.py` runs.
- `-m main` now counts as successful `main.py` entry-point evidence.
- Plan synchronization is forced after a small number of verified productive actions so progress cannot remain 0% while real work is being completed.
- Progress combines plan evidence with saved-file and successful-run evidence.
- Repeated failure signatures trigger root-cause mode.
- Recent model context is smaller to reduce latency on 8192-token local models.
- No-op writes/replacements are detected.
- Default autonomous run limit reduced to 60, with a stall supervisor that stops repeated recovery cycles instead of looping indefinitely.
