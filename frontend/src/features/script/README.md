# Script screen

The script step edits the video's lines directly. One text box writes `display_text` and `speech_text` with the same value, so the caption and the voice cannot drift apart. The document head owns the target length, the scene count and the tone. The length proposes the concept screen's recommended scene count. Length and count changes show their impact and wait for confirmation. Scene order changes by the grip or by the up and down controls, and the card menu repeats the scene actions. Inside a scene, each line has its own grip for reordering and a delete control; a scene keeps at least one line. Dragging either grip shows the whole card or line under the pointer. A focused line shows one grey border around the whole box, seconds included.

Choosing a tone shows the old and the new line in every changed scene without applying anything. Applying changes those lines, marks the scene 「바뀜」 and recounts the expected length. When no line can be re-said, the tone choice leaves the register alone and shows 「바꿀 문장이 없어요」 in the existing notice. An applied rewrite can be undone once; while a rewrite review is open the undo waits.

## User script

The route passes the video's original script to the screen. The mock loader puts those lines unchanged in the first scene, keeps `raw_text` and marks `source: 'user'`, and uses the synthetic draft only for the other scenes or when no script is present. The user's sentence is never wrapped or reworded.

## Confirmation gate

The screen never asks for scene previews. The step button saves and confirms the script, and the app opens Edit from it through the optional `onNext`. After confirmation the lines stay editable, so returning from the edit step shows one document. The shell's top bar carries no script step action; the document footer is the one seat.

The screen opens a session for the per-attempt key it receives. The workspace gives every creation attempt its own key and passes the video's language and original script; the interface language never enters the key, so switching labels does not reopen or reset the lines. Returning to the same attempt keeps the session. The server video id travels separately as `serverVideoId`, so the session key never reaches the video API paths.

## Scene count

The choices come from the concept screen's own rule. The app route reads `recommendedSceneCount` once and configures the script choices, so this feature keeps no second copy of the `30/60/120` to `5/8/11` mapping. Scene ids this session has issued are never issued again after a count drop, and a dropped scene loses its changed mark and its target.

## Fade and scroll

See the [design scroll rule](../../../../DESIGN.md#components). The document uses `ScrollPane` for the jump control; it does not expose scroll position for the fixed edge fade.

## Conversation contract

The conversation pane is not part of this feature. See [SPEC §8a](../../../../docs/SPEC.md#8a-대화-chat) for the interaction. The pane reads `useScript()` and calls these exports:

- `applyTone()` and `dismissTone()` for the tone decision (「✕ 모두 취소」, 「✓ 모두 적용」).
- `snapshot.rewrites` lists every scene whose rewrite waits for a decision. `applyRewrite(sceneId)` and `dismissRewrite(sceneId)` decide one scene (「✕ 취소」, 「✓ 적용」); with no scene they decide all of them, and applying all is one undo step. The card button 「AI에게 고칠 점 말하기」 does not rewrite; it calls `targetScene(id)`, so the scene chip, the caret and the hint come first, and the card shows 「대화 대상」 and 「왼쪽 대화창에 입력」 while `targetSceneId` names it. While a rewrite runs the same button place becomes 「멈추기」.
- `addLine(id)` appends one empty line to a scene, up to the four-line cap the edit panel also uses, and sets `focusLineId` so the screen moves the cursor into it; `acknowledgeLineFocus()` clears the request.
- `focusScene(id)` for a changed-scene jump; the screen scrolls to that scene and gives its card the grey element face.
- `clearTarget()` for the 「장면 N ×」 chip. `targetSceneId` names the scene and `sceneNumber(document, id)` gives its number.
- `targetScene(id)` selects a scene. `rewriteScene(id, instruction)` sends the current instruction, or uses the default rewrite when no instruction is given. `rewriteScript(instruction)` asks every scene in turn, one job per scene, and keeps only the scenes whose lines really change. `stopRewrite()` ends the whole run without applying anything.
- `snapshot.messages` is the script conversation: `postScriptUserMessage(text, sceneId)` records the instruction, `postScriptAppMessage(key)` records an answer, and a rewrite run with an instruction records its outcome. `requestedRegister(text)` identifies tone requests for `setRegister` and its preview.
- `undo()` for the one step back; the top bar's undo button calls it, and so does Ctrl or Cmd+Z outside a text box. The screen has no undo button of its own. `deleteLine(sceneId, lineId)` and `moveLineTo(sceneId, lineId, index)` each take one undo step.

## Server and mock paths

With a server video id, the screen waits for the draft job to end with an applied plan (`draftState`). A failed, cancelled or unapplied draft shows the load error and nothing is saved. When the draft has applied, `server-script.ts` reads the video and maps it to the document, putting the original script in the first scene as the user wrote it.

Confirming uses only existing endpoints: it re-reads the head, sends the length, tone, scene count and script as one `POST /videos/{id}/changes`, applies that plan if it asks for confirmation (the footer press is the user's confirmation), then calls `POST /videos/{id}/script/confirm` with the new revision. Edit opens only after the server answers `script_confirmed` or later. If anything fails the screen stays on Script with 「대본을 확인하지 못했어요」 and every edit is kept. A retry rereads the head; a save whose reply was lost is recognized and not sent twice, and any other change to the script text, order, length, tone or scene count on the server is reported instead of overwritten. The change request reuses its idempotency key for the same document and revision. Scene visuals, speakers and highlights a scene already has are carried over; a highlight on a line whose text changed is cleared.

Targeted chat first saves the user's draft without confirming the script. It then requests a scene plan against that revision and brings the proposed lines back to the existing preview. Applying changes only the target in the script session. Length and scene count use the existing script job after the user confirms the requested settings.

With `VITE_API_MODE=mock`, or when no server video id is passed, `api.ts` stays a mock boundary: it records the requests a transport would send and answers with synthetic data. The rewrite prefixes a scene's first line with a synthetic lead-in so a review can be shown; the tone shifter changes known Korean endings and leaves a line it cannot re-say as written. The real script job owns wording. The display and speech limits count code points, the same unit as the contract, and the screen error and the confirm boundary share that count.

## Verification

Run `npx vitest run tests/script` and `npx vitest run tests/edit` (including `tests/edit/script-server.test.ts`, which checks the draft wait, the save, the lost reply, the confirm failure and the entry into Edit) and `npx playwright test tests/script` from the frontend directory. The browser tests open the step at 1280 and 1920, check the reorder controls, the rewrite review, the tone preview, the new video and the scroll pane, and write the step captures for the pull request.
