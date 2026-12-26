# n8n-nodes-uplora

Write, check, schedule and follow social media posts from your [n8n](https://n8n.io) workflows, with
[Uplora](https://uplora.io): TikTok, Instagram, YouTube, Facebook, X, LinkedIn, Threads, Bluesky, Pinterest, Mastodon,
Google Business Profile, Tumblr, Telegram, Discord, Slack and WordPress.

- **Uplora** works with posts, files, accounts, open times, insights and reposts: 26 operations, also as tools for an AI agent.
- **Uplora Trigger** starts a workflow when a post goes live, fails or gets its time, or when an account has to be connected again.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [Example workflows](#example-workflows) ·
[Usage](#usage) · [Uplora Trigger](#uplora-trigger) · [Compatibility](#compatibility) · [Resources](#resources)

## Installation

In n8n, open **Settings**, then **Community nodes**, choose **Install a community node**, and enter:

```text
n8n-nodes-uplora
```

n8n's [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) has the other ways.

## Credentials

You need an Uplora workspace on a paid plan (Starter, Creator or Studio), and a personal API key:

1. In Uplora, open [AI agents and API](https://uplora.io/app/agents) and make a key. It starts with `upl_` and shows once.
2. In n8n, add a credential of the type **Uplora API** and paste the key. n8n tries it right away.

You choose what a key may do when you make it. Each kind includes the one before it:

| Key | What the nodes can do with it |
| --- | --- |
| **Drafts only** | Read everything, make and change drafts, add files, check posts and send them for review |
| **Drafts and scheduling** | Also give posts a time, move them, take them off the calendar, and schedule reposts |
| **Everything** | Also post right away, retry, change and delete live posts. The Uplora Trigger needs this kind, from the workspace's owner |

## Operations

| Resource | Operations |
| --- | --- |
| **Post** | Check, Create, Delete, Delete Live, Edit Live, Get, Get Insights, Get Many, Reschedule, Retry, Schedule, Send for Review, Unschedule, Update |
| **File** | Get (also downloads it), Get Many, Update, Upload |
| **Account** | Get Many |
| **Open Time** | Get Many, Get Next |
| **Insight** | Get |
| **Repost** | Cancel, Create, Get Many, Reschedule |

**Create** makes a post in one step. It takes the words, the files (from the step before, from web addresses or from your
library), the accounts, and when: at a set time, at the next open time of your posting plan, right away, as a draft, or sent
for review. Under **Platform Settings** a platform can have other words, and what only that platform has: a YouTube title,
a Pinterest board, who can see a TikTok, a Google Business offer.

## YouTube takes drafts only

YouTube wants a person to approve every video. So the node writes and checks drafts for YouTube, and a person schedules them in Uplora.
When you give such a post a time, the step stops with a link that opens the draft at that time. To let the other accounts go out by
themselves, give YouTube a post of its own. A channel's name, its playlists and its numbers are only in Uplora.

## Example workflows

Download one, and choose **Import**, then **From file**, in the menu of a new workflow. The note in each says what to fill in.

| Workflow | What it does |
| --- | --- |
| [Post from a form](examples/post-from-a-form.json) | Your team hands in photos or a video with the words. Each entry goes out at the next open time |
| [Schedule posts from Google Sheets](examples/schedule-from-google-sheets.json) | Each new row becomes a scheduled post. Its link comes back into the row, or what to fix |
| [Draft a post for every new article](examples/draft-from-your-blog.json) | A new article in your feed becomes a draft with its title and link |
| [Tell Slack when a post fails](examples/tell-slack-when-a-post-fails.json) | A message when a post didn't go out, with the reason, or when an account has to be connected again |
| [Plan posts with an AI agent](examples/plan-posts-with-an-ai-agent.json) | Chat about what's planned and have drafts written. Nothing goes out until you schedule it |

## Usage

**One item is one post.** To put several pictures in one post, bring them into one item first: n8n's **Aggregate** step does it,
with **All Item Data (Into a Single List)** and the option **Include Binaries**. Then leave **Input Binary Fields** empty, which takes all of them.

**Accounts** are chosen from a list. In an expression you can also name one: a handle like `@sunhouse`, a platform like `linkedin`
when you have one account there, or `group:Cafes` for everybody in a group. Commas go between several.

**Times** without an offset, like `2026-12-28 18:00`, are on the clock of your Uplora workspace, the one its calendar shows. One from
n8n, like `{{ $now.plus({ days: 2 }) }}`, keeps its own.

**Checks come first.** Before a post gets its time, every account's rules are checked. One that can't take the post, like Instagram
without a picture, is left out, and a note over the output says why. To post nowhere then, set **If an Account Isn't Ready** to
**Stop, and Post Nowhere**.

**Nothing goes out twice.** You can turn on **Retry On Fail**, or run an execution again from the list: the step goes on where it
stopped, with the same post. It also waits by itself when Uplora asks for a pause.

**When a step can't do it**, it says what to fix. With **On Error** set to **Continue (using error output)**, the step on that output
gets the whole reason in `{{ $json.error }}`, next to the item's own fields.

**Links of a new post.** With **When** set to Right Away, the additional field **Wait Until It's Live** holds the step until the post is
out, so the next one has its links.

**AI agents** can use the Uplora node as a tool. Give the agent one tool for each thing it may do, and start with **When** set to
Save as Draft.

## Uplora Trigger

Uplora sends a message to your workflow, so nothing is asked for again and again. The trigger adds the webhook in Uplora when you
publish the workflow, and takes it away when you unpublish it. It needs the key of the workspace's owner, set to Everything, and an
n8n that Uplora can reach at a public https address.

| Event | When |
| --- | --- |
| **Post Published** | A post is live on an account, with its link. Once for each account |
| **Post Failed** | A post didn't go out on an account, with the reason |
| **Post Scheduled** | A post was given a time, or moved to another |
| **Account Needs Reconnecting** | An account stopped accepting Uplora's login |
| **Account Disconnected** | An account was taken out of the workspace |

What a workflow gets when a post goes live:

```json
{
  "id": "4b0c1a52-7c56-4a0f-9a3c-2f6f0c7b9d11",
  "type": "post.published",
  "created_at": "2026-12-28T18:00:04.218Z",
  "workspace_id": "0e6f4a3b-5a0e-4f0c-8f7b-6b1f3f0a9c22",
  "data": {
    "post_id": "9d2f7c1e-3b7a-4c0e-8a55-1f0e2d3c4b5a",
    "target_id": "c3a1e5f7-2b4d-4f6a-9c8e-7d5b3a1f0e2c",
    "account": { "id": "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d", "platform": "instagram", "handle": "@sunhouse", "name": "Sunhouse" },
    "url": "https://www.instagram.com/reel/...",
    "platform_post_id": "17892...",
    "published_at": "2026-12-28T18:00:02.901Z"
  }
}
```

Every message is signed, and one that isn't from Uplora is turned away. A message that Uplora sends again starts nothing twice.

## Compatibility

Made for n8n 2, and tested with n8n 2.50.20.

## Resources

- [Uplora in n8n, step by step](https://developers.uplora.io/integrations/n8n)
- [Uplora's API reference](https://developers.uplora.io/reference) and [webhooks](https://developers.uplora.io/guides/webhooks)
- [n8n's guide to community nodes](https://docs.n8n.io/integrations/community-nodes/)

Questions and bugs: [help.uplora.io](https://help.uplora.io), hello@uplora.io, or an issue here.

## Development

```bash
npm ci
npm run build
npm test
npm run lint
```

`npm run dev` opens an n8n with these nodes in it. What changed in each version is in the [changelog](CHANGELOG.md).

## License

[MIT](LICENSE.md)
