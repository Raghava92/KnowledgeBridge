# knowledgebridge (Python)

Dependency-free client for the KnowledgeBridge REST API. See `sdk/README.md` in the repository for set-up.

```python
import os
from knowledgebridge import KnowledgeBridge

kb = KnowledgeBridge("https://kb.example.com", os.environ["KB_TOKEN"])
print(kb.me().name)
print(kb.ask("How many days of annual leave do new employees get?").answer)
```

Tests: `python -m unittest discover -s tests`
