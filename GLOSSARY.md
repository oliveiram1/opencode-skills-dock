# OpenCode Skills Dock

Skills Dock helps you browse skills and see which ones you’ve used in the current OpenCode session.

## Language

**Skill**:
A set of instructions the agent can load into a conversation.

**Skill mention**:
An `@` reference to a skill in a draft or sent message. A mention alone doesn’t confirm that the skill loaded.

**Source**:
The skill’s author, or its repository when the author is unknown. If neither is known, the source is **Unknown source**.
_Avoid_: Author as a label for a group that includes repositories

**Loading**:
A request to load the skill is pending or in progress. This status gives no indication of how long the agent follows the instructions.
_Avoid_: Running, active

**Compaction**:
The process of summarizing a session’s earlier messages. Only a successful compaction resets the record of which skills count as **Used**.

**Used**:
The skill loaded successfully at least once since the latest successful compaction, or since the session began if none occurred. A failed or unconfirmed request leaves this status unchanged.
_Avoid_: Loaded, used this session

**Token estimate**:
The approximate size of a skill’s instructions in tokens. A combined estimate counts each used skill once, even if it loaded several times.

**Estimated context share**:
The token estimate as a percentage of the model’s context limit. Actual context usage may differ.
