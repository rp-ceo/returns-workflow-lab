# Licences and attribution

The application source is available under the [MIT licence](../LICENSE). The mark and boots illustration are part of the project's local assets. The fictional shop, messages and warehouse records do not contain merchant data.

| Component | Role | Source and terms |
| --- | --- | --- |
| Geist and Geist Mono | Bundled typography | [Geist project](https://github.com/vercel/geist-font) · SIL Open Font License 1.1 · [Geist](../assets/geist-LICENSE.txt) · [Mono](../assets/geist-mono-LICENSE.txt) |
| Pyodide 0.27.7 | Local Python runtime in a browser worker | [Source and licence](https://github.com/pyodide/pyodide/tree/0.27.7) · [pinned files](../pages/runtime.sha256) |
| CPython | Python runtime | [PSF licence](https://github.com/python/cpython/blob/v3.12.7/LICENSE) |
| wllama and its compatibility build | Optional local inference runtime | [wllama](https://github.com/ngxson/wllama) · MIT · [distributed notice](https://rp-ceo.github.io/returns-workflow-lab/ai/LICENSE.txt) |
| LFM2.5 1.2B Instruct | Optional download for local drafting | [Liquid AI](https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF) · [model terms](../pages/ai/LFM-LICENSE.txt) |
| Qwen2.5 1.5B | Comparison using recorded intent predictions via Ollama | [Model](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct) · [recording method](verification.md) |
| PyTorch | Optional training of the compact tagger and writer | [Training instructions](../training/README.md) · [PyTorch](https://github.com/pytorch/pytorch) |

The build ships Python and Pyodide notices under `python/`, typeface notices beside the fonts and the optional browser runtime licence under `ai/`. The standalone file includes licences under **Workspace → Workflow**. It contains the small writer, without LFM or Qwen weights. The [npm lockfile](../package-lock.json) identifies the versions used by the site builder. A separate n8n installation is needed only to execute the [workflow definition](../automation/n8n/README.md).
