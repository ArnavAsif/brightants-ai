# Tweako AI — AI Configuration & Structured Operation Protocol

## Provider-Independent Architecture

The extension asks the provider directly with the user's own key; see [AI_PROVIDER_SETUP.md](./AI_PROVIDER_SETUP.md). The table below is about the optional gateway in `apps/api`, which the extension no longer uses:

| Provider | Env Variable | Streaming | Structured JSON | Vision | Prompt Caching |
| --- | --- | --- | --- | --- | --- |
| OpenAI | `OPENAI_API_KEY` | Yes | Yes | Yes | Yes |
| Anthropic | `ANTHROPIC_API_KEY` | Yes | Yes | Yes | Yes |
| Google Gemini | `GEMINI_API_KEY` | Yes | Yes | Yes | Yes |
| OpenAI-Compatible | `OPENAI_COMPAT_BASE_URL` | Yes | Capability-checked | Optional | Optional |
| Local Ollama | `OLLAMA_BASE_URL` | Yes | JSON mode | Optional | No |

Every request goes to the configured AI provider, because keyword matching cannot understand design intent. The deterministic local solver (font size, colors, spacing, icons, sticky headers, animations, sections, responsive rules, English & Bangla) is used only in **Local-Only Privacy Mode** or when the gateway is unreachable.

The model receives an outline of the elements in scope, each with a `ref` it can target directly, plus the design tokens. Invalid or unsafe operations are dropped one by one and reported as warnings; the rest of the plan is still applied. When **Send screenshot to AI** is on, a JPEG of the visible tab is attached for vision-capable providers.

## Structured Operation Schema (`v1.0.0`)

AI providers never emit executable JavaScript. Every response must conform to `AIEditPlanSchema` (`@webmorph/shared-schema`) and pass `@webmorph/security-engine`:

```json
{
  "schemaVersion": "1.0.0",
  "summary": "Add an arrow icon to the selected button",
  "requiresClarification": false,
  "operations": [
    {
      "type": "setStyle",
      "target": "selected-element",
      "properties": {
        "display": "inline-flex",
        "align-items": "center",
        "gap": "8px"
      }
    },
    {
      "type": "insertIcon",
      "target": "selected-element",
      "position": "inside-end",
      "icon": "arrow-up-right",
      "size": 16
    }
  ]
}
```

Supported operations: `setText`, `setStyle`, `removeStyle`, `setAttribute`, `removeAttribute`, `insertElement`, `insertIcon`, `insertSection`, `replaceImage`, `moveElement`, `duplicateElement`, `removeElement`, `addResponsiveRule`, `addAnimation`, `attachBundledBehavior`.

## Privacy, Redaction & Prompt Injection Defense

- Context collection defaults to the narrowest scope (`selected-element`) with configurable token budgeting.
- Passwords, `autocomplete="cc-*"`, credit card numbers, JWTs, Bearer tokens, API keys, and configurable emails/phones are redacted before leaving the browser.
- HTML comments are stripped and all webpage HTML is fenced inside `<<<UNTRUSTED_START:...>>>` ... `<<<UNTRUSTED_END>>>` boundaries.

## Post-Application QA & Bounded Self-Correction

After applying AI transactions, `@webmorph/ai-engine` runs deterministic checks (target resolution confidence, contrast ratio, horizontal overflow, opacity visibility) and performs at most 2 bounded deterministic self-corrections before emitting an honest `AIQualityReport`.
