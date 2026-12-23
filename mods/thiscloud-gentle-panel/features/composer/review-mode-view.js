import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  renderGentleActionRow,
  renderGentlePillButton,
  renderGentlePopoverShell,
} from "../../shared/ui/gentle-window-kit.js";
import { buildReviewConfirmationPrompt } from "./review-mode-model.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

/**
 * Renders the Gentle GPUI-style `MODO DE REVISIÓN` floating popover (`frame: "none"`)
 * anchored above the composer eye button. Enforces explicit two-step confirmation
 * before mutating repo (`--scope clone`) or machine-wide (`--scope global`) RDD state.
 */
export function renderReviewModePopover(
  viewModel,
  t,
  {
    fonts = null,
    pendingConfirm = null,
    busy = false,
    onRequestToggle,
    onConfirmToggle,
    onCancelConfirm,
  } = {},
) {
  const sz = resolveUiFontScaler(fonts);
  const dangerColor = t.blocked ?? t.ansi1 ?? "#e06c75";
  const warnColor = t.working ?? t.ansi3 ?? "#e5c07b";

  const scopeTitle = pendingConfirm?.scope === "clone" ? viewModel.repoRow.title : viewModel.globalRow.title;

  const rows = pendingConfirm
    ? []
    : [
        renderGentleActionRow(
          {
            id: "review-mode-row-clone",
            title: viewModel.repoRow.title,
            subtitle: viewModel.repoRow.statusLabel,
            actionLabel: viewModel.repoRow.actionLabel,
            highlighted: true,
            disabled: busy || viewModel.repoRow.disabled,
            variant: "ghost",
            onAction: (_e, cx) => onRequestToggle?.("clone", viewModel.repoRow.nextEnabled, viewModel.repoRow.blockedByGlobal, cx),
          },
          t,
          fonts,
        ),
        renderGentleActionRow(
          {
            id: "review-mode-row-global",
            title: viewModel.globalRow.title,
            subtitle: viewModel.globalRow.statusLabel,
            actionLabel: viewModel.globalRow.actionLabel,
            highlighted: false,
            disabled: busy || viewModel.globalRow.disabled,
            variant: "ghost",
            onAction: (_e, cx) => onRequestToggle?.("global", viewModel.globalRow.nextEnabled, false, cx),
          },
          t,
          fonts,
        ),
      ];

  if (pendingConfirm) {
    const prompt = buildReviewConfirmationPrompt(pendingConfirm.scope, pendingConfirm.nextEnabled, {
      blockedByGlobal: pendingConfirm.blockedByGlobal,
    });
    rows.push(
      v_flex()
        .id("review-mode-confirm-box")
        .w_full()
        .mt(2)
        .p(14)
        .gap(10)
        .rounded(12)
        .border(1)
        .border_color(warnColor)
        .bg(t.surface ?? t.raised)
        .child(
          div()
            .text_size(sz(12))
            .font_semibold()
            .text_color(t.foreground)
            .child(scopeTitle),
        )
        .child(
          div()
            .text_size(sz(12))
            .text_color(t.muted)
            .child(prompt),
        )
        .child(
          h_flex()
            .w_full()
            .justify_end()
            .gap(8)
            .child(
              renderGentlePillButton(
                {
                  id: "review-mode-cancel-btn",
                  label: "Cancelar",
                  variant: "ghost",
                  disabled: busy,
                  onClick: (_e, cx) => onCancelConfirm?.(cx),
                },
                t,
                fonts,
              ),
            )
            .child(
              renderGentlePillButton(
                {
                  id: "review-mode-confirm-btn",
                  label: busy ? "Aplicando…" : (pendingConfirm.nextEnabled ? "Activar" : "Desactivar"),
                  variant: pendingConfirm.nextEnabled ? "primary" : "danger",
                  disabled: busy,
                  onClick: (_e, cx) => onConfirmToggle?.(pendingConfirm.scope, pendingConfirm.nextEnabled, cx),
                },
                t,
                fonts,
              ),
            ),
        ),
    );
  }

  if (viewModel.error) {
    rows.push(
      div()
        .id("review-mode-error")
        .w_full()
        .px(10)
        .py(6)
        .rounded(8)
        .bg(t.surface ?? t.raised)
        .text_size(sz(11.5))
        .text_color(dangerColor)
        .child(viewModel.error),
    );
  }

  return renderGentlePopoverShell(
    {
      id: "thiscloud-review-mode-popover",
      eyebrow: viewModel.eyebrow,
      summary: viewModel.summary,
      hint: pendingConfirm ? "" : viewModel.hint,
      fonts,
      children: rows,
    },
    t,
  );
}
