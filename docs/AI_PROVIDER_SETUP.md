# AI provider setup

Every user brings their own key. The extension holds no key of ours and never falls back to one.

1. Settings, AI provider: choose one.
2. Get a key: opens the provider's own key page. Paste the key and press Connect.
3. Chrome asks for access to that one provider. Allow it.
4. The key is checked and the models are listed. This costs nothing.
5. Pick a model. Test model sends one tiny request, which can cost a fraction of a cent.

| Provider | How the key is checked | Free or paid shown | Tested against the real service |
| --- | --- | --- | --- |
| OpenRouter | `/key`, then the public model list | Yes, from its price list | Model list and wrong key. No generation |
| Anthropic | Model list | No | List, test and a page edit |
| Google Gemini | Model list, all pages | No | List, test and a page edit |
| OpenAI | Model list | No | Wrong key only |
| DeepSeek | Model list | No | Wrong key only |
| Groq | Model list | No | Wrong key only |
| Mistral | Model list | No | Wrong key only |

OpenAI, DeepSeek, Groq and Mistral follow their official documentation, but nobody has run them with a working key yet. Do that before telling testers they work.

## What the statuses mean

- **Connected**: the key was accepted and a model list came back. It does not prove that every model may be used.
- **Not tested yet**: no request was made with this model.
- **Works with your account**: a real request succeeded in this session.
- **Red text**: what the provider said, for example no credit, no access to the model, or model gone.

## Rules in the code (`packages/ai-engine/src/providers.ts`)

- No model names are built in. The list is kept for 6 hours in memory, renewed after that or with Refresh models, and dropped when the key changes.
- Embedding, audio, moderation and batch-only models are hidden. OpenAI's list says little about each model, so there the name decides, and a new kind of model could slip through or be hidden.
- A paid request is never repeated by itself. Only reading the list is tried twice.
- The model is never switched by itself. If it is gone, the user is told and picks another one.
- A request is stopped after 90 seconds of silence or 5 minutes in all.

## Adding a provider

Add an entry to `PROVIDERS` with the address, key page, list and request functions, add its privacy link in `apps/website/public/privacy.html`, raise `CONSENT_VERSION` if what is sent changes, and add a test in `tests/security/ai-providers.test.ts`. The manifest takes the address from the same entry.
