---
title: Help assistant
summary: The help assistant answers questions about SkillForge from this help, in your interface language. It is read-only: it explains how to do things but never changes anything.
section: start
learn:
  - What the help assistant can and cannot do
  - How the Getting started and Ask a question modes differ
  - Where to open the assistant and who may use it
  - What happens to your conversation and when to double-check an answer
  - What the assistant knows about versions and release notes
related: pages/help, pages/admin-assistant, pages/artifact, pages/me-agents
---

The help assistant is a chat built into the Help center. It answers questions about SkillForge from the topics of this help, in your interface language: in the English interface it reads the English help and answers in English, and in another installed language it does the same in that language. When it points you somewhere, it links to help topics. Links in answers open only pages inside the help; any other address is shown as plain text.

The assistant is read-only. It does not publish, install, update, move artifacts through the lifecycle or change settings, and it never acts on what you tell it to do. It knows the help and your role. When you open it about an artifact you can see, or in Getting started when your agents have outdated artifacts, it also receives those artifacts' release notes so it can tell you what changed between versions. The notes are written by artifact authors; they go to the model provider with your question. Notes of artifacts you cannot see are not included. You take any install or update steps yourself.

## Turning it on

The assistant is off until an administrator connects a model and turns it on (the Assistant and LLM page at `/admin/assistant`). While it is off, the Help center has no Assistant tab and the side help panel has no button for it. If you expect the assistant and do not see it, ask your administrator.

## Opening the assistant

- In the Help center, choose the **Assistant** tab next to **Help topics**. It opens in the **Getting started** mode.
- In the side help panel (press `?` on any page), choose **Ask the assistant**. The assistant opens in the **Ask a question** mode and knows which page you came from, so you can ask about that page directly.

To go back to reading topics, choose the **Help topics** tab.

## Two modes

- **Getting started** is for new users. The assistant starts the conversation itself: it first asks what you want to do and which agent tool you use, then suggests a step-by-step path through the help.
- **Ask a question** answers your question. If the question is ambiguous, the assistant first asks one or two clarifying questions.

Switch modes with the buttons at the top of the chat; switching starts a new conversation. Enter sends a message and Shift+Enter starts a new line. **Stop** interrupts an answer that is being written, and **New conversation** clears the current one.

## What it knows about versions

From the Versions tab of an artifact page, **Ask the assistant what is new in this artifact** (`artifact-ask-whats-new`) opens a consultation about that artifact. The chat shows a context mark (`assistant-artifact-context`) and a button (`assistant-ask-whats-new`) that sends the question about the latest versions. From My agents, **Ask the assistant what is new for my agents** (`me-agents-whats-new`) opens Getting started; the assistant can then name outdated artifacts in your snapshots and what is new in them.

Release notes of artifacts you can see are sent to the model provider with the question. The assistant never updates or installs anything — it only explains.

## Who can use it

Any signed-in user, whatever the role. Visitors who are not signed in see an invitation to sign in instead of the chat. API tokens used by agents through MCP cannot call the assistant. The administrator may set a daily limit of requests per user: the number of requests left today is shown under the input, and once it reaches zero the assistant is available again the next day (days are counted in UTC).

## Privacy

- Conversations are not stored on the server. The server keeps only daily counters of requests and tokens per user, without any text.
- The conversation history lives in this browser tab. It survives a page reload, but closing the tab or choosing **New conversation** removes it, and other tabs and devices do not see it.
- Your messages go to the model provider that the administrator connected, which may be an external service.
- When SkillForge works for Agent Space, the chat has a field for an **Agent Space task budget grant** (`assistant-budget-grant`): the answers are then paid from that task's budget. The grant is sent with each question and kept only while the page is open — not in the conversation history, not on the server. Leave it empty to use the shared budget. If Agent Space refuses the grant (it was revoked or has expired, or its task is no longer claimed), the chat says so with `budget_grant_rejected`: get a new grant and ask again. If the task's budget is spent, the chat says so with `llm_budget_exhausted`: raise the budget in Agent Space or use a grant of another task — asking again will not help.

> [!WARNING]
> Do not paste passwords, API tokens, keys or other secrets into the chat. The assistant never needs them, and the text of every message is sent to the model provider.

## When answers can be wrong

The assistant writes its answers with a language model, and models make mistakes. It may misread the help, mix up two similar features or describe a button that does not exist, more often with small local models or with questions the help does not cover. Treat an answer as a pointer: open the linked help topics and check the steps there before you act, especially before irreversible operations such as purging an artifact or deleting a backup. If an answer contradicts the help, the help is right.

## Error codes

The API and the CLI return these codes, the interface shows a sentence instead. General codes: [API error codes](getting-started/error-codes).

| Code | Why it happens | Fix |
|---|---|---|
| `assistant_disabled` | An admin has not turned the assistant on, or has turned it off. | Use the search of the help centre, or ask an admin. |
| `assistant_not_configured` | The address of the API or the model is not set. | An admin fills them in on the page of the assistant. |
| `assistant_daily_limit` | You have used your questions for today. | Ask again tomorrow (the day changes by UTC), or ask an admin to raise the limit. |
| `budget_grant_unsupported` | A task budget grant was sent, but this server does not work with Agent Space. | Ask without the grant. |
| `llm_unauthorized` | The model provider refused the key of the server. | The operator checks `SKILLFORGE_LLM_API_KEY` and `SKILLFORGE_LLM_KEY_ORIGINS`. |
| `llm_rate_limited` | The provider answered that there are too many requests. | Try again in a minute. |
| `llm_timeout` | The model did not answer within the time set by the admin. | Ask a shorter question or try later. If it repeats, an admin raises the timeout. |
| `llm_upstream_error` | The provider cannot be reached or answered with another error. | Try later. An admin uses **Test connection** on the page of the assistant. |
| `llm_disabled` | A model task other than the chat, such as writing change notes, is turned off or not set up. | An admin turns the task on in the same settings. |
