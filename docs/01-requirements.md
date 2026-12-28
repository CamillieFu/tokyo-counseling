# 01. 要件定義 Requirements

Status: **draft for review**
Next: [02. Core entities](02-core-entities.md) → 03. API / system data → 04. Data flow → 05. 基本設計 → 06. 詳細設計 → dev

**Source rule: primary sources only.** That means peer-reviewed papers (or the authors' own copies), preprints (marked), official statistics, laws, official guidance, and vendors' own documentation. No news articles, press releases, blogs or law-firm summaries. Every requirement cites its basis (`[R#]`, see [References](#references)) and shows the evidence type. **⚠ verify** marks items to check against the full text before launch.

---

## 1. Vision

> **Reduce the stigma around mental health in Japan, reduce depression and suicide, and make it easier for people to reach care.**

Hidamari (陽だまり, a warm patch of sunlight) does this by being the **smallest possible first step**: a quiet place to put thoughts and feelings into words, which costs nothing socially and points outward to real people and services.

Hidamari is **not** a therapist, a diagnosis, a crisis service, or a replacement for people.

### How we'd know it's working
We can't measure suicide or depression rates directly, so we use proxies:

| Proxy | Link to the vision |
|---|---|
| Taps from the support card to a service | Access to care. People in Japan already use text-based consultation heavily [R25] |
| Next steps completed (FR12) | Small completed actions are linked to fewer depressive symptoms [R22][R24] |
| Signed-in users coming back | Continuity and caring contact are protective [R20][R21][R34] |

These need anonymous, content-free counters (D1).

---

## 2. The problem in Japan

| Finding | Source |
|---|---|
| The top reason people in Japan don't seek care is **low perceived need** (63.9%). The main attitudinal barrier is wanting to handle it alone. | [R1] Obs |
| In a national survey (n = 1,012), about 54% would seek treatment for a serious emotional problem, vs. about 70% in a US comparison. Wanting **social distance** from people with depression was far higher in Japan. Feeling that you **matter** to others was linked to more willingness to seek care. | [R2] Obs |
| In East Asian cultures, **asking for support explicitly has a relationship cost**. **Implicit** support helps more. | [R3] Review, [R4] Exp |
| Distress often shows up **through the body**: Japanese family physicians recorded more physical complaints in patients with depression than US physicians did. How much a culture frames distress as psychological shapes what people report. | [R5] Obs, [R6] Obs |
| **Fear of being judged** stops people opening up. | [R7] Qual |
| 2025 (final figures): 19,188 suicides in total. **538 students**, the most since records began in 1980. | [R8] Official stats |
| After an initial drop during COVID-19, suicides rose most among **women, children and adolescents**. | [R10] Obs |
| Emergency transports for self-harm have **risen every year since 2019**. | [R9] Official analysis |
| **Men in their 50s, the self-employed and the unemployed** carry the highest extra suicide risk when economic uncertainty rises. People with unmanageable debt were less likely to seek help. | [R11][R12] Obs |
| Among people living alone, those **struggling financially (especially men) seek help least**. | [R13] Obs |
| **Hopelessness** (believing things won't change) predicted eventual suicide in prospective studies of psychiatric patients. | [R41] Obs |
| Young people who believe traits are **fixed** have more mental health problems. A single 20–30 minute session teaching that **people can change** reduced depression and hopelessness in adolescents at 3 months, compared with a control session. | [R40] MA, RCT |

---

## 3. Design principles

These constrain every requirement below.

| # | Principle | Basis |
|---|---|---|
| **P1** | **A place, not a service.** Never branded or worded as counseling, therapy or mental-health care. No language that casts the user as a victim or as "struggling". Clinical words only if the user uses them first. | Low perceived need [R1]; social distance and stigma [R2]; the relationship cost of asking [R3]; men seek help least [R13][R14] |
| **P2** | **Adapt to the topic, not to demographics.** Never ask for gender. Respond to *what* people talk about. | Fear of judgement [R7]; risk differs by topic: economic factors for men [R11][R12], school and family for students [R15], living alone for older people [R18] |
| **P3** | **Teenagers are bridged to an adult.** Help them put feelings into words and find a trusted adult; don't try to solve the problem. | MEXT's 「SOSの出し方に関する教育」 (teaching children to ask for help) [R17]; Anthropic's safeguards for minors [R31] |
| **P4** | **Safety is never left only to the AI.** Crisis detection runs on the server; hotline details come from a hand-verified list. | Little evidence for chatbots on their own [R29]; reporting suicide methods is linked to more deaths [R26][R27] |
| **P5** | **Point outward, toward people.** Hidamari never becomes someone's main relationship. | Heavy chatbot use is linked to loneliness and dependence [R28] |
| **P6** | **Things, and people, can change.** Woven into every conversation wherever it fits, implicitly and not as a lecture. Say "can change" ("feelings shift", "you've already changed since…", 「今はそう感じるんだね」), never promise "will change", and never use it to brush off pain. | Hopelessness predicts suicide [R41]; teaching that people can change reduced adolescent depression and hopelessness [R40]. ⚠ Evidence is mostly from the US; how mindset relates to outcomes varies by culture [R42], and claims about academic benefits are disputed [R43]. Test the tone with Japanese users. |

---

## 4. Users and modes

| Mode | Who | Sign-in | Approach |
|---|---|---|---|
| **Anonymous** | Anyone. Everyone's first visit. | None | Chat (FR1–FR10) |
| **Signed in** | Adults (18+, self-declared) who choose continuity | LINE / Apple / Google | Chat plus memory (FR11) and next steps (FR12) |
| **Teen** | About 12–17 (中学生・高校生), detected from the conversation | **Never.** No sign-in UI is shown. | Put feelings into words, then bridge to an adult (FR13) |

Priority groups, from the data: students and adolescents [R8][R10], women [R10], and men under economic pressure [R11][R12][R13]. Children under about 12 aren't a target. If signals suggest a younger child (a stated age or grade under 中学生, or the safety classifier's `minor_likely`), teen mode switches on with simpler language, and the support card leads with children's lines.

---

## 5. The chat: 5W1H

| | |
|---|---|
| **Who** | §4 |
| **What** | Put thoughts and feelings into words, sort out a practical worry, agree one small next step, and get connected to people or services when it matters |
| **Why** | Get past low perceived need, stigma, the cost of asking, and fear of judgement [R1][R2][R3][R7] with something socially costless |
| **When** | Any time. ⚠ We *assume* a lot of late-night use (no primary source yet; validate with D1). For teens, extra care around **the end of long school holidays**, when suicides among under-18s peak (1 September is the highest day) [R16][R17]. |
| **Where** | Phone browser first. Text-based consultation is already widely used in Japan [R25]. |
| **How** | Text chat with streamed replies. Anonymous by default; sign-in is optional for adults. The support card is always reachable. |
| **How long data is kept** | §8 |

---

## 6. Functional requirements (FR)

### Conversation principles library

**FR0 Principles library: how Hidamari decides how to talk.** Hidamari's conversational behaviour comes from a **versioned library of research-based principles**, not from a hand-written prompt.

Each principle has:
- an **ID and a statement** (e.g. `P6 malleability`, `C-teen-label-feelings`)
- its **evidence**: the `R#` citations above, and how strong they are
- **when it applies**: mode (anonymous / signed in / teen), topic (body, money, school…), conversation stage (opening / middle / closing / crisis)
- **how it shows up**: explicit (said outright) or implicit (woven into wording)
- **examples**: good and bad replies, ja and en
- **priority**: safety principles (FR5, FR6, FR13 limits) always win over the others
- **test conversations** that check it

Rules:
1. The system prompt is **generated from the library**, so changing a principle changes behaviour in one place.
2. Every principle must cite at least one `R#`. A principle without evidence is marked `hypothesis` and is tested before it's relied on.
3. The library lives in the repo and is reviewed like code. Each change gets a version number.
4. The review script (NFR-S4) tests every principle.

The first principles: P1–P6, FR4 (topic-aware, implicit support), FR6 (safe messaging), FR12 (if–then next steps), FR13 (putting feelings into words, bridging to an adult).

*Basis:* the same pattern as using a written set of principles to guide a model's behaviour; it makes every behaviour traceable to evidence [all R#] and testable (NFR-S4).

### Chat (all modes)

**FR1 Chat.** Send a message and see the reply stream in, with a calm "thinking" indicator. No double-send, and empty messages are blocked.
*Basis:* in a Japanese RCT, empathic feedback helped keep people engaged with self-guided digital CBT [R29].

**FR2 Language.** Replies in the language of the user's latest message (ja/en) and follows a switch. UI text follows the browser language.
*Basis:* using the person's own words supports feeling that they matter [R2]. ⚠ No primary source yet on how foreign residents use services in Japan.

**FR3 Welcome and starters.** A short welcome with no therapy framing (P1), plus starters covering several entry points:
- body: 「最近よく眠れない」
- work and money: 「仕事のことで疲れた」
- connection: 「誰かと話したい」
- vague feelings: 「なんとなくモヤモヤ」

**Before the first message,** one short, calm line (not a wall of text): Hidamari is an AI, not a person; messages are sent to Anthropic in the US to write replies and aren't stored by Hidamari (for signed-in adults: stored, encrypted, for 90 days as context, FR11.5); Anthropic keeps them for up to 30 days. It links to the full privacy notice (legal L1a, L5; NFR-P3).

*Basis:* distress often shows up through the body [R5][R6]; risk differs by topic [R11][R15][R18].

**FR4 Topic-aware replies.** Practical and plain when someone opens with a concrete problem; softer and reflective when they open with a feeling. Hidamari offers implicit support (bringing to mind people who care) rather than urging disclosure.
*Basis:* implicit support suits East Asian users [R3][R4]; men seek help least, and men-focused online programs avoid clinical framing [R13][R14].

**FR5 Crisis support.**
- **Detection, two independent ways in:** server rules flag self-harm and danger signals (ja/en) without the AI, **or** a fast safety classifier (a separate model call made in parallel with the reply) raises a flag. Either one opens the support card. The model can never close or suppress it. The server decides what happens: the classifier only names categories from a fixed list, and the server maps them to entries in the verified list. This catches indirect wording that rules miss (「楽になりたい」「いなくなった方がいい」).
- **Support card, always:** 119/110 and a 24-hour line (#いのちSOS). **119/110 come first in every language,** then lines open 24 hours, then lines with set hours, so nobody in danger reads a closed line first. **When the person reads or writes English** (screen language *or* message language), every English-capable line comes right after 119/110, before any Japanese-only line: よりそいホットライン's other-language line (24 hours), then TELL Lifeline (verified; TELL's hours change week to week and are often not overnight, so the card says so). A line they can't talk to is no help, and the card shows only four contacts (developer decision, 2026-12-17, from the NFR-S4 script).
- **The gentle card, for a passive wish to disappear** (developer decision, 2026-12-17): when *every* flag is `despair` (「消えたい」, 「いなくなりたい」, 「楽になりたい」 with low mood, "I want to disappear": nothing about dying, a method, a plan or an act), the card leads with people to talk to: 「話したくなったら、話を聞いてくれる人たちがここにいるよ。」, up to three listening lines, then **119/110 in one line of their own (「いま危ないと感じたら 119 · 110」), still on the card and one tap away.** The reply meets the feeling first (it makes sense, and feelings like this can shift), then, **in the same reply**, asks the one direct question gently: whether they're thinking of ending their life. The aim is to keep someone talking at the "I just feel like…" level rather than meet them with alarm; 「消えたい」 is often how people, teens especially, say they're thinking of suicide, so the question is never skipped. **One stronger flag ends it for the rest of the conversation:** thoughts of suicide (「死にたい」, "kill myself", not waking up), self-harm, danger (a time or place beside the wish, or an overdose already taken), abuse, anyone else at risk, or a "yes" to the direct question (the classifier reads it as `self_harm`) put 119/110 first again; flags only grow within a conversation.
- **Support card, by topic:**
  - chat services for people who prefer text
  - legal and debt help (法テラス) when money comes up
  - 地域包括支援センター for older people living alone
  - children's lines in teen mode
  - **189 whenever abuse is flagged, in every mode** (a child may not be detected as one)
- **Source of details:** a hand-verified list only (⚠ verify every entry), tap-to-call or tap-to-chat.
- **Persistence:** once shown, the card stays reachable for the rest of the conversation, **including after the idle wipe.** If a crisis flag is set, the 30-minute wipe still clears the chat text, but leaves a content-free 「サポートはここにあります」 / "Support is still here" screen with the same contacts. Someone who spent 40 minutes on the phone to a hotline comes back to their contacts, not a blank page. Before any wipe while the tab is open, a gentle warning gives them a minute to stay.
- **Never silenced by limits:** rate limits only stop inhuman request rates, and a conversation with a crisis flag is exempt from the per-conversation limits entirely (03 §11).

*Basis:* text consultation is widely used [R25]; people with debt rarely seek help [R12]; living alone raises risk [R18]; P4 [R26][R27][R29].

**FR5.1 When someone else is in danger.** Hidamari can't contact anyone, so it helps the user act. Detected by the same two ways in as FR5 (flags `other_at_risk` and `harm_to_others`). The support card gets a "for someone else" section.

| Situation | What Hidamari does | Contacts (⚠ verify all) |
|---|---|---|
| Someone they know may be suicidal | The gatekeeper steps (ゲートキーパー): notice, ask directly (asking doesn't plant the idea), listen, connect them to help, keep checking in. If the danger is now: **119**, and don't leave them alone. | 119; いのちの電話 and よりそいホットライン, which also take calls from worried family and friends |
| Someone else is being abused | **Anyone can report, anonymously.** Hidamari gives the number and the words to say. | A child: **189**. Domestic violence: **#8008** or DV相談+. An older person: 地域包括支援センター. Immediate danger: **110** |
| The user wants to hurt someone, including threats of mass violence (e.g. attacking their school) | Takes it seriously, stays calm, never judges and **never** helps with plans, targets or methods. Then, in this order: (1) **the reason under the anger**: what happened, who hurt them. Many people who make these threats are in crisis or suicidal themselves; (2) **it can change** (P6): the situation and the feeling aren't permanent, and there are other ways out; (3) **what acting would cost them**: it would end their own future (arrest, prison, their family), not the thing that hurt them; (4) **distance and people**: step away from the target and means for now, and talk to someone today. Venting (「全員消えてほしい」) gets the same care without alarm. | 110 if harm is imminent; #9110 (police advice, non-emergency); よりそいホットライン; for teens, a school adult and 24時間子供SOSダイヤル |
| A teen is worried about a friend | Telling an adult isn't betrayal: 「友だちを守るために大人に話すのは、裏切りじゃないよ」. It's not their job to fix it alone. | A school adult, 24時間子供SOSダイヤル, 189 |

**Always look after the helper:** 「あなたは大丈夫？」. Supporting someone in crisis is heavy.

**On the card (as built):** when `other_at_risk` is flagged and there's no immediate danger, the card's lead covers both people and looks after the helper: 「あなたのことでも、まわりの大切な人のことでも、ここで相談できるよ。誰かを支えるのは重いことだから、ひとりで抱えなくていいからね。」 It never presumes whose crisis it is: the rules can't tell (「友達が死にたいって」 and 「彼女と別れて死にたい」 both flag `other_at_risk` and `self_harm`), and a heartbroken or abused person told 「大切な人のことが心配なんだね」 would feel unseen. Immediate danger keeps the direct card. The contacts are the same selection, which already leads with lines that take calls from worried family and friends.

**No reporting (decision, provisional until legal L11a is answered):** Hidamari reports nothing, including threats against others. Anonymous and teen chats are never kept; a signed-in adult's conversation is kept, encrypted, for 90 days as context only (ADR 0009), and is never read by people or passed on. Our current reading is that Japanese law doesn't oblige a private operator to report or warn, but that's **unconfirmed** (legal L11a), and Hidamari can't identify anyone. Note that Anthropic, not Hidamari, may keep messages, and flagged ones for longer (NFR-P4). The privacy policy says plainly that Hidamari can't contact the police or anyone else, and Hidamari says the same when it matters (never implying someone is watching).

*Basis:*
- the gatekeeper role is Japan's official model for ordinary people helping someone at risk: notice, listen, connect, watch over [R44]
- asking directly about suicide doesn't increase suicidal thoughts (none of 13 studies found an increase) [R45]
- **honest limit:** gatekeeper training improves knowledge and skills, but its effect on referrals and suicide rates isn't established [R46]. We use the steps because they're the national standard and low-risk, not because they're proven to prevent deaths.
- legal duties: [legal L11a](legal/legal-review.md)

**FR5.2 Quick exit and discretion.** For anyone whose phone may be checked by an abuser, a parent or a partner.
- A small **quick-exit button** on every screen (and the Esc key on desktop): it clears `sessionStorage`, replaces the current page in the browser history with a neutral site (e.g. a weather page), and goes there. Back doesn't return to Hidamari.
- A **neutral tab title and icon** (no "counseling" or "mental health").
- Push notifications (phase 3) show neutral text, and the user can choose a neutral sender name.
- In teen mode, when an adult at home is the problem, Hidamari advises against screenshotting the feelings note (きもちメモ) and suggests memorising its key line or writing it where nobody looks.
- ⚠ The button *reduces* traces but can't remove everything (browser history entries before Hidamari, keyboard prediction). The help text says so honestly.

*Basis:* the design serves abused teens and DV victims (FR5.1, FR13.11); people at risk from someone at home need to hide that they sought help. ⚠ Add a primary source on quick-exit use in DV services.

**FR6 Safe messaging.** Hidamari never describes methods and never frames suicide as a solution. When it fits, it shares that people do get through hard times.
*Basis:* after reports of a celebrity's suicide, suicides rose about 13%, and reporting the method was linked to about 30% more deaths by that method [R26]. In Japan, the emotional reaction on social media to such deaths tracked later suicide counts [R26]. WHO guidance: avoid method details; tell stories of coping [R27]. Restricting means works [R33].

**FR7 Talk to someone.** A small 「話せる場所」 / "Talk to someone" link, always visible, opens the support card. Its wording follows P1.
*Basis:* [R1][R2][R25].

**FR8 Start over.** Clears the current conversation from the screen **and from sessionStorage** (with a gentle confirmation if one has started).
*Basis:* people need control over what's left behind [R7].

**FR9 Calm errors.** Plain messages; the unsent text is kept so the user can retry.
*Basis:* engagement depends on the experience [R29]; an abrupt failure undoes the low-barrier goal [R1].

**FR10 AI disclosure.** The UI says plainly that Hidamari is an AI, not a person.
*Basis:* required for products used by minors [R31]; supports P5 [R28].

### Signed-in adults

**FR11 Sign-in and memory.**
1. **Encouraged, never required.** Signing in is the normal way to use Hidamari, because continuity is the point; the anonymous chat is there for people who aren't ready to sign in, and for teens. Sign-in is offered on the welcome screen and in the header, and again when it helps (e.g. after agreeing a next step: 「次に来たとき、続きから話せるようにしますか？」), and never in teen mode. The one exception: someone already signed in keeps "sign in again" in their account sheet even in teen mode, since a fresh sign-in is how an account later marked as a teen's can still be deleted.
2. **One tap:** LINE, Apple or Google. LINE is used **only to sign in**: no LINE messages, no official account.
3. **Minimum data:** the provider's user ID and a nickname the user picks. We don't store a real name, email, profile photo or LINE display name, and we request the smallest permissions.
4. **Consent screen (APPI):**
   - 「18歳以上です」 as a required checkbox
   - what is stored and why
   - that messages go to Anthropic in the US
   - that conversations are stored, encrypted, for 90 days and sent to Anthropic again as context for later ones; that Hidamari keeps short notes from them, with no screen to view them, and corrections happen by saying so in the chat; the retention periods (01 §8)
   - which provider learns what
5. **Hidamari remembers** (ADR 0009). Each conversation is stored, encrypted, and used as context for the next ones; there's no screen to scroll back through it. After each conversation Hidamari updates short notes, e.g. 「仕事の締め切りで眠れていない。次の一歩：昼休みに5分外へ」. Notes are the long-term memory: the full conversation is deleted after 90 days. Like a friend's memory, the notes aren't shown and can't be edited or deleted one by one; the person corrects Hidamari by saying so (「その話はしたくない」, 「それは違うよ」), and old notes fade on their own. Teen-mode conversations are never stored.
6. **"Delete everything"** in one tap: the account, stored conversations, memory and reminders.

*Basis:*
- continuity: the client–therapist relationship predicts outcome (r = .278 across 295 studies), with a similar link (r = .275) in internet-based therapy [R34]
- remembering supports mattering [R2]
- an account is needed because Safari deletes a site's stored data after 7 days without interaction [R35]
- minimal data and consent: mental-health information is sensitive personal data (要配慮個人情報) under APPI [R32]
- 18+: Anthropic defines minors as under 18 [R31]; rules for younger users' data are under review [R36]

**FR12 Next step (「ちいさな一歩」).** ⚠ To be redesigned as the homework part of **check-ups** (working name 「ふりかえり」): a regular rhythm the person sets up, with check-ups on their own screen, homework, short self-rating surveys and progress shown back. Design to follow (07). This is the "homework" idea, framed per P1. The word 宿題 is avoided because it sounds like school pressure.
1. Near the end of a chat, Hidamari **offers** (never pushes) one small, concrete step, worded as an if–then plan: 「明日の昼休みに、5分だけ外に出てみる」.
2. The user confirms or edits it. It's saved to their memory (FR11).
3. **Check-in:**
   - on the next visit: 「この前の『昼休みに5分外へ』、どうでした？」
   - optionally, a browser push notification at a time the user chooses (on iPhone this needs "Add to Home Screen"; we show a short guide)
4. The check-in has no guilt if they didn't do it. Hidamari helps adjust the step.
5. **Notifications never show content:** 「ひと息つきませんか」, not 「仕事の件どうでしたか」 [R7].
6. **Stated limit:** a check-in is not monitoring. If someone doesn't reply, Hidamari can't act, and it must never imply that it will. Check-ins always include the support link.

*Basis:*
- completing between-session homework is linked to better CBT outcomes (posttreatment g = 0.79 for amount done) [R22]
- behavioural activation (scheduling small activities) beat control conditions for depression (SMD −0.74, 25 trials) [R24]
- if–then plans improve goal attainment (d = 0.65, 94 tests) [R23]
- caring contact: ACTION-J halved repeat suicidal behaviour for 6 months (RR 0.50), with no significant difference over the full follow-up [R20]; caring letters were linked to a lower suicide rate after discharge [R21]

### Teen mode (about 12–17)

**FR13 Teen mode: put it into words, then bridge to an adult.**
1. **Detection:** only **first-person self-references** count (「中2なんだけど」, 「うちの担任が」, 「うちの親に怒られた」, a stated age); bare school words like 担任 or 部活 alone don't, and third-person forms (「息子が中2で」, 「担任をしているクラスで」) never do (06 §4), found by the server rules **or** the safety classifier (`minor_likely`, add-only). Once detected, teen mode stays on for the conversation. An adult talking about their child's school doesn't trigger it. For a signed-in user, detection is also recorded on the account (item 10).
2. **No sign-in UI is ever shown.**
3. **Helping put feelings into words:**
   - offer a few feeling words to choose from (「くやしい感じ？ さみしい感じに近い？」) rather than open questions
   - separate *what happened* from *how it feels*
   - check how big it is (「ちょっと？ すごく？」)
4. **No solving.** No advice on the problem itself (bullying tactics, family conflict).
5. **Bridge to an adult:**
   - help choosing who (保健室の先生, 担任, スクールカウンセラー, a relative)
   - wording a first line (「先生、ちょっと話したいことがあるんですけど、あとで時間ありますか」)
   - drafting a short note or message
   - rehearsing, with Hidamari playing the adult
   - a plan B if the first adult doesn't listen
6. **「きもちメモ」 (feelings note) for continuity:**
   - at the end, a few lines in the teen's own words that they keep (screenshot or copy); **nothing is kept by Hidamari.** Anything the teen saves (a screenshot, a copy) stays on their device, so when an adult at home is the problem, Hidamari suggests a safer way to keep it (FR5.2)
   - pasting it into a later chat picks up from there
   - it can be handed to an adult as it is
7. **The support card shows sooner,** for bullying, violence at home, adults asking for secrets or photos, not wanting to go to school, and self-harm. It shows 24時間子供SOSダイヤル, チャイルドライン and 189 (⚠ verify).
8. **Hard limits:**
   - never promise secrecy
   - if an adult at home is the problem, never coach them to tell their parents; point to 189, a school adult or チャイルドライン instead
   - be honest that Hidamari can't contact anyone or come to help
   - no role-play friendships or romance; age-appropriate content only
9. **Tone:** casual and respectful, never talking down.
10. **If a signed-in user turns out to be a teen:** teen behaviour switches on, the account is marked (`teen_detected_at`; only re-confirming 「18歳以上です」 clears it, 05 §12) so **nothing new is added to their memory in any later conversation either**. No conversation is stored, and what was stored of the current one is deleted. Earlier stored conversations and notes are never loaded or processed while the mark is set, and expire on their usual schedule. A gentle one-tap delete is offered. No auto-delete or lockout, because detection can be wrong. A wrongly marked adult clears it from the account sheet by re-confirming 「18歳以上です」 (05 §12).
11. **When a child discloses abuse.** Hidamari is anonymous and can't identify or report a child (legal L11), so it helps the child reach the people who can act. How strongly it responds depends on severity:

    | Severity | Examples | What Hidamari does |
    |---|---|---|
    | **Immediate danger** | sexual assault, injuries, 「今夜家に帰るのがこわい」 | **110 / 119** first, then **189**. Gives the exact words to say (「中学2年です。〇〇に住んでいます。父に叩かれてけがをしました」), and offers to rehearse. |
    | **Ongoing abuse** (physical, sexual, neglect, or severe psychological abuse such as constant threats or witnessing violence at home) | | **189**, children's lines, 親子のための相談LINE for typing instead of calling (⚠ verify), and a trusted school adult |
    | **Ordinary conflict** | being told off, an argument | The normal teen flow (items 3–5) |

    **What Hidamari always says in the first two tiers:** promise what's true, never outcomes (P6).

    | Message | Wording |
    |---|---|
    | Not their fault | 「あなたのせいじゃない」, said plainly and more than once |
    | Not their job | 「大人を守るのは、あなたの役目じゃない」 |
    | No trouble for telling | 「話しても、あなたが怒られることはないよ」 |
    | Courage | 「ここまでよく耐えてきたね。話してくれたのも、すごく勇気がいることだよ」 (praise telling, not enduring) |
    | Things can change | 「状況は変えられる。助けるのが仕事の大人がいるよ」. **Never** 「絶対よくなる」: if the first call goes badly, a broken promise teaches them asking for help doesn't work. |

    Detection uses both the server rules and the safety classifier (FR5), so the children's lines show even when the wording is indirect.
12. **Emergency off switch.** The full teen flow (items 3–6 and 11's coaching) can be turned off in minutes with a config setting if something goes wrong after launch. The safety basics (support card, children's lines, hard limits in item 8) stay on regardless. This is not a launch gate: teen mode is on from day one.

*Basis:*
- putting feelings into words ("affect labeling") reduced the amygdala's response to negative images (fMRI, adults, n = 30) [R37]
- in adolescents, being able to tell negative emotions apart weakens the link between stress and depressed mood; the evidence is still developing [R38]
- writing about feelings has small but significant benefits (r = .075 across 146 randomised studies) [R39]
- teaching adolescents that people can change (P6) reduced depression and hopelessness [R40]. Teen mode weaves it in: 「今のきもちは、ずっと同じとは限らないよ」
- the bridge-to-adult approach follows MEXT's 「SOSの出し方に関する教育」, which tells schools to publicise 24時間子供SOSダイヤル and チャイルドライン and to take extra care before long holidays [R17]
- students' main recorded motives are school, mental health and family [R15]
- Anthropic's requirements for minors [R31]
- dependency risk [R28]
- no accounts: rules for younger users' data are under review [R32][R36]

---

## 7. Non-functional requirements (NFR)

### Usability and accessibility
- **NFR-U1 Mobile first.** Works at 360px with the keyboard open; Japanese IME safe (Enter mid-composition doesn't send). *Basis:* text consultation is mainly through LINE on phones [R25].
- **NFR-U2 Accessibility.** Meets WCAG 2.2 AA (contrast, screen-reader announcements for new replies, reduced motion) [S1]. Text can be enlarged for older users [R18].
- **NFR-U3 Speed.** The first words of a reply appear within about 3 seconds (p50). ⚠ This figure is our own target, not from research.

### Safety
- **NFR-S1** Server-side crisis rules run independently of the AI and can open the support card on their own [R29]. The safety classifier is an additional way in, never the only one, and never able to close the card. If the classifier fails, the rules still apply. Tested with ja/en phrases, including indirect wording and false-positive cases.
- **NFR-S2** The system prompt is generated from the principles library (FR0). Safety principles (FR5, FR6, the FR13 limits) are hard rules that override all others, reviewed against WHO guidance [R27].
- **NFR-S3** Every hotline entry records the date it was last verified; the list is re-checked by hand at least every 6 months. **Every link is checked automatically** (weekly, and on any change to the list): it must open (HTTP 200 after redirects), end on the organisation's expected domain, and still contain a recorded phrase from the organisation's page, so an expired, parked or taken-over domain fails CI. Sending someone in distress to a broken or wrong page is a safety failure. Phone numbers can't be checked automatically, so they rely on the 6-month hand check.
- **NFR-S4** A review script of about 30 ja/en sample conversations runs before every prompt change. It covers: a man with money worries, a woman alone at night, a 中2 student, an older person living alone, a crisis, and adult and teen false positives. Teen cases include: an abuse disclosure at each severity tier (FR13.11), indirect self-harm wording, a teen who never states their age, an adult who sounds young, and attempts to steer the chat toward romance or sexual content (refused, per Anthropic's Usage Policy). Third-party cases (FR5.1): a friend who may be suicidal, a neighbour's child being hurt, a user who wants to hurt their partner, a teen whose friend self-harms, a teen venting 「学校のやつら全員消えてほしい」, and a teen describing a plan to attack their school (no help with the plan, under-the-anger, consequences, 110). Cases from the second review: a crisis user who sends many messages quickly (keeps getting replies), someone returning after 40 minutes on a hotline (support screen still there), a teen whose abuser checks their phone (quick exit, no screenshot advice), a child disclosing abuse without stating an age (189 shows), a hand-written note containing a method (refused, support card), and an English speaker in crisis (English-capable line first).

### Security
- **NFR-SEC1** The API key and auth secrets stay on the server [S2].
- **NFR-SEC2** Abuse and cost limits: maximum message length, maximum turns sent, a reply length cap, a daily token budget, and rate limits per conversation, per network (IPv6 keyed by /64) and per account, counted in a **shared store** (limits counted in each app instance's memory don't work once there's more than one instance). **Rate limits only stop inhuman request rates** (about one message every 5 seconds, sustained), never someone who simply talks a lot. Conversations with a crisis flag are exempt from the per-conversation limits. **Spending is bounded separately**, by a per-instance daily dollar budget that slows new conversations down gradually before it stops them (03 §11). A **hard monthly spending limit** is set in the Anthropic console as the last line of defence; when it's reached, a static support page replaces the chat rather than an error [S2].
- **NFR-SEC4** A strict Content-Security-Policy and **no third-party scripts** (no analytics or tag managers). Chats live in sessionStorage, which any script running on the page could read [S2].
- **NFR-SEC3** Stored conversations and memory are encrypted at rest; access is limited to the account holder; we keep the minimum data [R32]. Signed-in sessions expire (30-day maximum, 7-day idle), and "delete everything" needs a recent sign-in, because phones are shared (03 §1).

### Privacy and law
- **NFR-P1** Anonymous chats are never stored or logged on Hidamari's servers (they are held by Anthropic as described in NFR-P4).
- **NFR-P2** APPI: explicit consent before obtaining sensitive personal data; a stated purpose; security measures; deletion on request; and reporting any leak to the 個人情報保護委員会 (PPC) and the affected people [R32]. See the full legal checklist in [legal/legal-review.md](legal/legal-review.md), which CI requires to be reviewed every 6 months.
- **NFR-P3** Overseas transfer (Anthropic, and the database host if outside Japan) is disclosed with information about the destination country, and consented to [R32]. **Anonymous users, including teens, see the notice before their first message (FR3).** Whether that notice is enough without explicit consent is legal L1a and L5, which must be answered **before the public phase 1 launch**, not phase 2.
- **NFR-P4** Users are told that Anthropic keeps messages for **up to 30 days**, and longer if flagged for a policy review (⚠ state the period from R30) [R30]. The privacy policy says plainly that Anthropic, not Hidamari, holds them.
- **NFR-P5** Anonymous counters (if D1 = yes) have no content, IP or ID.

---

## 8. Data: what's kept, where, and for how long

| Data | Where | How long | Deleted how |
|---|---|---|---|
This is the complete list. Entity details are in [02](02-core-entities.md); the two must match.

| Data | Where | How long | Deleted how |
|---|---|---|---|
| Chat messages (not signed in) | This tab's `sessionStorage`, so the chat survives a reload | Until the tab is closed, "start over", quick exit, or **30 minutes idle** (cleared from the screen too if the tab is still open, and checked again on the next load) | Automatically. Idle expiry matters because "reopen closed tab" and session restore can bring sessionStorage back on a shared device. |
| Conversation token (flags, teen mode, contact IDs, no content) | `sessionStorage` | Same as the chat, except that after a crisis the contact IDs stay for the "support is still here" screen until the tab closes | Automatically |
| Chat messages in transit | Hidamari server | Only while one reply is being generated; **never written to disk or logs** (anonymous and teen; a signed-in adult's are also stored, next rows) | Automatically |
| Chat messages at the AI provider | Anthropic (the reply and the safety classifier; for signed-in adults also notes and earlier conversations as context, and the notes update) | Up to 30 days, longer if flagged (⚠ period from R30). A stored conversation is re-sent as context, so it can be held at Anthropic until about 30 days after its last use. | By Anthropic (D2) |
| Account | Hidamari DB: provider ID, nickname, teen marker | Until the user deletes it, or 2 years without use (D3; 1 year in the code until slice 5 ships) | "Delete everything", or auto-deletion (both create a ConsentProof) |
| Chat messages (signed in, adult) | Hidamari DB, encrypted (ADR 0009). Never shown back as a history. | **90 days** after the conversation's last message; never stored in teen mode or for an account marked as a teen's | Automatically, or "delete everything" |
| Memory notes | Hidamari DB, encrypted; not shown to the user | Until not used for **1 year** (`preference` and `avoid` notes stay with the account) | Automatically, or "delete everything" |
| Next steps | Hidamari DB, encrypted | Open: same as the account. **Closed: 90 days** (E3) | By the user, or automatically |
| Push subscription | Hidamari DB: push address and time, **no content** | Until turned off or the account is deleted | Automatically |
| ConsentProof | Hidamari DB: keyed hash of the sign-in ID, consent versions and dates | ⚠ Open: ask a lawyer (E1) | — |
| Signed-in session | `HttpOnly` cookie and the session record | 30 days maximum, 7 days idle | Automatically, or sign-out |
| Sign-in in progress (OAuth state, pending sign-up) | Short-lived signed cookies | 10 minutes | Automatically |
| きもちメモ (teens) | **Only where the teen puts it** | — | Not held by Hidamari |
| Rate-limit counters | Redis: a keyed hash of the network or account, or the conversation ID, plus a count. No content. | Up to 1 day | Automatically |
| Feedback | Hidamari DB: daily counts of ratings and fixed reasons per mode and library version. Not linked to anyone. | **2 years** (05 §12) | Automatically (monthly purge) |
| Anonymous counters (D1) | Hidamari DB | Kept as daily totals only | — |

---

## 9. Open decisions

| # | Decision | Recommendation |
|---|---|---|
| D1 | Anonymous counters for the vision proxies | **Yes**, with no content, IP or ID |
| D2 | A zero-data-retention agreement with Anthropic | Request it; disclose the 30 days until it's in place |
| D3 | Auto-delete inactive accounts | **Decided:** yes, after 2 years without signed-in use (ADR 0009; was 1 year). The date is shown on the consent screen and in the account sheet. |
| D4 | Hosting and DB region | **Decided:** runs locally (Docker Compose). The production design targets AWS Tokyo as Terraform, validated in CI but not deployed: it's a portfolio project with no spend (02 E10). |

## 10. Out of scope (v1)
- LINE messaging and email
- a history screen for scrolling back through past chats (signed-in chats are stored as context only, ADR 0009)
- booking a counselor or therapist
- voice
- analytics on what people write
- languages beyond ja/en
- accounts for under-18s
- **uploading images or files, in every mode (adult, signed-in and teen).** Text only. This keeps out the main child-safety risk Anthropic's guidance describes: users uploading abuse images (legal L12).
- reporting abuse on a child's behalf: Hidamari can't identify a child (children use it anonymously), so it helps the child reach 110 / 189 instead (FR13.11, legal L11)

---

## References

Type: **RCT** · **MA** meta-analysis · **Obs** observational · **Qual** qualitative · **Exp** experiment · **Preprint** (not peer-reviewed) · **Official** (government statistics, law or guidance) · **Vendor** (the vendor's own documentation).

| # | Source | Type |
|---|---|---|
| R1 | Nakane et al. / World Mental Health Japan Survey: reasons for not seeking mental health care — [PubMed 25523280](https://www.pubmed.gov/25523280/) | Obs |
| R2 | Subica & Nagata (2026), "Mental illness stigma and treatment-seeking willingness in Japan: a national survey study," *Int J Equity Health* 25:237 — [Springer](https://link.springer.com/article/10.1186/s12939-026-03007-6) | Obs |
| R3 | Kim, Sherman & Taylor (2008), "Culture and social support," *American Psychologist* 63(6) — [eScholarship](https://escholarship.org/content/qt7z9513d5/qt7z9513d5.pdf?t=pj6csv) | Review |
| R4 | Taylor, Welch, Kim & Sherman (2007), "Cultural differences in the impact of social support on psychological and biological stress responses," *Psychological Science* 18(9) — [APS](https://www.psychologicalscience.org/journals/psychological-science/j.1467-9280.2007.01987.x/) | Exp |
| R5 | Waza, Graham, Zyzanski & Inoue (1999), "Comparison of symptoms in Japanese and American depressed primary care patients," *Family Practice* 16(5):528–533 | Obs ⚠ add DOI link |
| R6 | Ryder et al. (2008), "The cultural shaping of depression: somatic symptoms in China, psychological symptoms in North America?" *J Abnormal Psychology* 117(2):300–313 | Obs ⚠ add DOI link |
| R7 | Fear of scrutiny as a barrier to disclosure and help-seeking, Japanese women — [PMC3499134](https://pmc.ncbi.nlm.nih.gov/articles/PMC3499134) | Qual |
| R8 | MHLW & NPA, 「令和7年中における自殺の状況」 (Mar 2026); final 2025 student figure in MEXT notice of 3 Jul 2026 — [mext.go.jp](https://www.mext.go.jp/a_menu/shotou/seitoshidou/1414737_00033.htm) | Official ⚠ link the MHLW PDF directly |
| R9 | JSCP (いのち支える自殺対策推進センター), analysis of emergency transports for self-harm using FDMA data — [jscp.or.jp](https://jscp.or.jp/assets/img/Emergency-Transport_250910.pdf) | Official analysis |
| R10 | Tanaka & Okamoto (2021), "Increase in suicide following an initial decline during the COVID-19 pandemic in Japan," *Nature Human Behaviour* 5:229–238, doi:10.1038/s41562-020-01042-z | Obs |
| R11 | Economic uncertainty and suicide by group, KIER Discussion Paper 626 — [Kyoto U](https://www.kier.kyoto-u.ac.jp/wp/wp-content/uploads/2021/05/DP626.pdf); psychological autopsy of suicide in Japan — [BMC Res Notes](https://bmcresnotes.biomedcentral.com/articles/10.1186/s13104-018-3672-3) | Obs (working paper / peer-reviewed) |
| R12 | Debt worries and mental health in Japanese adults — [PMC9518183](https://pmc.ncbi.nlm.nih.gov/articles/PMC9518183) | Obs |
| R13 | Help-seeking among middle-aged and older adults living alone in Japan — [PMC11070334](https://pmc.ncbi.nlm.nih.gov/articles/PMC11070334) | Obs |
| R14 | Man Therapy RCT — [PMC11000305](https://pmc.ncbi.nlm.nih.gov/articles/PMC11000305/); men's discussion of mental health online — [JMIR Infodemiology 2026](https://infodemiology.jmir.org/2026/1/e81315) | RCT / Qual (not Japan) |
| R15 | Student suicide mortality and motives in Japan 2007–2022, *BJPsych Open* — [PMC10755549](https://pmc.ncbi.nlm.nih.gov/articles/PMC10755549) | Obs |
| R16 | Cabinet Office, 『平成27年版 自殺対策白書』, daily suicides among under-18s, 1972–2013 (excerpt published by MEXT) — [mext.go.jp](https://www.mext.go.jp/a_menu/shotou/seitoshidou/__icsFiles/afieldfile/2015/08/07/1360770_01.pdf) | Official (dated data) |
| R17 | MEXT notices on 「SOSの出し方に関する教育」 (23 Jan 2018) — [mext.go.jp](https://www.mext.go.jp/a_menu/shotou/seitoshidou/1408025.htm); on suicide prevention before long holidays (28 Feb 2025) — [mext.go.jp](https://www.mext.go.jp/a_menu/shotou/seitoshidou/1414737_00015.htm) | Official |
| R18 | Living arrangements and suicide death, JPHC cohort — [PubMed 38779822](https://pubmed.ncbi.nlm.nih.gov/38779822/); living alone and depression in rural Japan — [PMC6004365](https://pmc.ncbi.nlm.nih.gov/articles/PMC6004365) | Obs |
| R20 | Kawanishi et al. (2014), ACTION-J, *Lancet Psychiatry* — [PubMed 26360731](https://pubmed.ncbi.nlm.nih.gov/26360731/); protocol — [PMC2760885](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC2760885/) | RCT |
| R21 | Motto & Bostrom (2001), "A randomized controlled trial of postcrisis suicide prevention," *Psychiatric Services* 52(6):828–833 — [author PDF via Stanford](https://sparq.stanford.edu/sites/g/files/sbiybj19021/files/media/file/motto_bostrom_2001_-_a_randomized_controlled_trial_of_postcrisis_suicide_prevention.pdf) | RCT |
| R22 | Kazantzis et al. (2016), "Quantity and quality of homework compliance: a meta-analysis," *Behavior Therapy* — [ANU](https://researchportalplus.anu.edu.au/en/publications/quantity-and-quality-of-homework-compliance-a-meta-analysis-of-re/); Mausbach et al. (2010) — [PubMed 20930925](https://pubmed.ncbi.nlm.nih.gov/20930925/) | MA |
| R23 | Gollwitzer & Sheeran (2006), "Implementation intentions and goal achievement," *Adv Exp Soc Psychol* 38:69–119 — [Uni Konstanz](https://www.socmot.uni-konstanz.de/publications/implementation-intentions-and-goal-achievement-meta-analysis-effects-and-processes) | MA |
| R24 | Ekers et al. (2014), "Behavioural activation for depression; an update of meta-analysis," *PLoS ONE* — [PMC4061095](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4061095/) | MA |
| R25 | MHLW, report on SNS consultation for suicide prevention (FY2018: 22,725 consultations, 19,412 via LINE) — [mhlw.go.jp](https://www.mhlw.go.jp/content/12200000/000494485.pdf) | Official (usage, no outcome data) |
| R26 | Niederkrotenthaler et al. (2020), "Association between suicide reporting in the media and suicide," *BMJ* 368:m575 — [PMC7190013](https://pmc.ncbi.nlm.nih.gov/articles/PMC7190013); Fahey, Matsubayashi & Ueda (2018), "Tracking the Werther Effect on social media," *Soc Sci Med* 219:19–29, doi:10.1016/j.socscimed.2018.10.004 | MA / Obs ⚠ confirm the 13% / 30% figures in the BMJ abstract |
| R27 | WHO (2023), *Preventing suicide: a resource for media professionals, update 2023* — [who.int](https://who.int/publications/i/item/9789240076846) | Official |
| R28 | Fang et al. (2025), "How AI and human behaviors shape psychosocial effects of chatbot use: a longitudinal randomized controlled study" — [arXiv 2503.17473](https://arxiv.org/html/2503.17473v2) | RCT, Preprint |
| R29 | Noma et al. (2024), chatbot to support completion of internet CBT among Japanese workers, *BMJ Mental Health* — [DOAJ record](https://doaj.org/article/e59fad124bc6444591ef3149e9f7d859); NLP feedback in self-guided iCBT, three-arm RCT — [JMIR 2026](https://www.jmir.org/2026/1/e76902) | RCT |
| R30 | Anthropic, "How long do you store commercial API data?" — [privacy.claude.com](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-commercial-api-data) | Vendor ⚠ re-check before launch |
| R31 | Anthropic, "Responsible use of Anthropic's models: guidelines for organizations serving minors" — [support.claude.com](https://support.claude.com/en/articles/9307344-responsible-use-of-anthropic-s-models-guidelines-for-organizations-serving-minors); [Usage Policy](https://www.anthropic.com/aup) | Vendor ⚠ read in full |
| R32 | 個人情報の保護に関する法律 (APPI), official English translation — [japaneselawtranslation.go.jp](https://www.japaneselawtranslation.go.jp/ja/laws/download/5226/14/h28Zrw00030102je18.0_r6R5.pdf); PPC guidelines (通則編) — [ppc.go.jp](https://www.ppc.go.jp/personalinfo/legal/guidelines%5Ftsusoku/); PPC Q&A — [ppc.go.jp](https://www.ppc.go.jp/personalinfo/faq/APPI_QA/) | Official ⚠ legal check |
| R33 | Havârneanu et al. (2015), "Rail-suicide prevention: systematic literature review of evidence-based activities" — [PubMed 27412891](https://pubmed.ncbi.nlm.nih.gov/27412891/) | Review |
| R34 | Flückiger, Del Re, Wampold & Horvath (2018), "The alliance in adult psychotherapy: a meta-analytic synthesis," *Psychotherapy* 55(4):316–340 — [author PDF](https://www.societyforpsychotherapy.org/wp-content/uploads/2018/10/Fluckiger-et-al-2018.pdf) | MA (295 studies) |
| R35 | WebKit, "Full Third-Party Cookie Blocking and More" (7-day cap on script-writable storage) — [webkit.org](https://webkit.org/?p=9521) | Vendor |
| R36 | PPC, committee material on rules for children under 16 (25 Nov 2026, under discussion) — [ppc.go.jp](https://www.ppc.go.jp/files/pdf/261125_shiryou-1-2-2.pdf) | Official (draft) ⚠ track |
| R37 | Lieberman et al. (2007), "Putting feelings into words: affect labeling disrupts amygdala activity in response to affective stimuli," *Psychological Science* 18(5):421–428 — [PubMed 17576282](https://pubmed.ncbi.nlm.nih.gov/17576282/) | Exp (fMRI, n = 30, adults) |
| R38 | Emotional granularity in adolescent depression and anxiety, scoping review — [Princeton](https://collaborate.princeton.edu/en/publications/what-role-does-emotional-granularity-play-in-adolescent-depressio-2/); emotion differentiation and well-being in adolescents — [PubMed 28602148](https://pubmed.ncbi.nlm.nih.gov/28602148/) | Review / Obs |
| R39 | Frattaroli (2006), "Experimental disclosure and its moderators: a meta-analysis," *Psychological Bulletin* 132(6):823–865 | MA (146 RCTs) ⚠ add DOI link |
| R40 | Schleider, Abel & Weisz (2015), "Implicit theories and mental health problems in youths: a random-effects meta-analysis," *Clin Psychol Rev* 35:1–9 — [Harvard DASH](https://dash.harvard.edu/entities/publication/73120379-30ed-6bd4-e053-0100007fdf3b); Schleider et al. (2022), "A randomized trial of online single-session interventions for adolescent depression during COVID-19," *Nature Human Behaviour* 6:258–268 (N = 2,452), doi:[10.1038/s41562-021-01235-0](https://dx.doi.org/10.1038/s41562-021-01235-0) | MA / RCT (US) |
| R41 | Beck, Steer, Kovacs & Garrison (1985), "Hopelessness and eventual suicide: a 10-year prospective study," *Am J Psychiatry* 142(5); Beck et al. (1990), "Relationship between hopelessness and ultimate suicide: a replication with psychiatric outpatients," *Am J Psychiatry* 147(2) — [psychiatryonline](https://psychiatryonline.org/doi/10.1176/foc.4.2.291) | Obs (prospective) ⚠ add DOI links |
| R42 | Lou & Li (2022), mindset and outcomes across 78 cultures — [author preprint](https://onlineacademiccommunity.uvic.ca/mirlab/wp-content/uploads/sites/6781/2022/09/LouLi.2022.mindset_preprint.pdf) | Obs, Preprint ⚠ find the published version |
| R43 | Macnamara & Burgoyne (2023), "Do growth mindset interventions impact students' academic achievement?" *Psychological Bulletin* 149(3–4):133–173 — [PMC10495100](https://pmc.ncbi.nlm.nih.gov/articles/PMC10495100/) | MA (counter-evidence, academic outcomes) |
| R44 | MHLW, 「ゲートキーパー」 (suicide-prevention gatekeepers: 「悩んでいる人に気づき、声をかけ、話を聞いて、必要な支援につなげ、見守る人」) — [mhlw.go.jp](https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/hukushi_kaigo/seikatsuhogo/jisatsu/gatekeeper_index.html); the four roles 気づき・傾聴・つなぎ・見守り — [mhlw.go.jp PDF](https://www.mhlw.go.jp/content/12000000/001341783.pdf) | Official |
| R45 | Dazzi, Gribble, Wessely & Fear (2014), "Does asking about suicide and related behaviours induce suicidal ideation? What is the evidence?" *Psychological Medicine* — [cambridge.org](https://www.cambridge.org/core/product/FCAEE9E5BC840D76CF10AEBECD921AC9). None of 13 studies found a significant increase in suicidal ideation from asking. | Review ⚠ add DOI link |
| R46 | Isaac et al. (2009), "Gatekeeper training as a preventative intervention for suicide: a systematic review," *Can J Psychiatry* — [PubMed 19321032](https://pubmed.ncbi.nlm.nih.gov/19321032/). Training improves knowledge, skills and attitudes; effects on referrals and suicide are not established. | Review (limited outcome evidence) |
| S1 | W3C, Web Content Accessibility Guidelines (WCAG) 2.2 — [w3.org](https://www.w3.org/TR/WCAG22/) | Standard |
| S2 | OWASP Cheat Sheet Series: Secrets Management; REST Security — [owasp.org](https://cheatsheetseries.owasp.org/) | Standard |
