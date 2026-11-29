# Export screen

The workspace owns the current video and stage. Export checks that the edit snapshot belongs to that video. The edit provider owns the submitted generation job and supplies the same job to edit progress and export.

## States

- No video: a short note and a way back to the edit step.
- Not made yet: confirming the scenes opens the output check. It shows the opening promise, ending answer, claims with source excerpts, assumptions, and the fact-checking caveat. Pressing Make the video submits the checked revision and returns to edit for progress.
- Making: one sentence and a way back to edit. The screen draws no progress and no cancel control.
- Interrupted: show the stopped part and allow a retry when the existing job is retryable.
- Made: the result card opens after the job finishes and the latest files have been read. See the [result card spec](../../../../docs/components/dialog.md) for dismissal, [SPEC §8a](../../../../docs/SPEC.md#8a-대화-chat) for scene targeting, and [criterion 13](../../../../docs/SPEC.md#102-부분-수정과-재사용-1013) for carrying settings forward. Export writes those settings to the current workspace preset.

## Top bar seat

`ExportNextAction` and Edit's `SaveActions` supply the [save controls](../../../../docs/SPEC.md#10a2-기기와-배치) from the current video's job and edit snapshot. The export controls stay disabled with a reason until the result is ready.

## Time and usage

Activity spans cover the current video across stages. Visible time is split by job state and hidden tabs do not add working time. An ambiguous batch stays marked unconfirmed and is not resent because the activity endpoint adds spans without deduplication. Build time and regenerated scenes come from job records; values with no evidence read 「미확인」.

## Mock run

Mock mode shares the edit job and current video. The player and the download buttons use synthetic MP4 and SRT data; fixture responses still supply the regular resource shapes.

## Verification

Browser coverage uses synthetic data at 1280px and 1920px. The repository fast check is the local gate; browser suites run in CI.
