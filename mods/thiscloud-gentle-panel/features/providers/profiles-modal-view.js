import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { resolveDoneColor } from "../todos/todos-model.js";
import { resolveProviderColor } from "./model-picker-model.js";
import {
  PROFILE_EFFORT_OPTIONS,
  buildProfileRoleRows,
  listProfileNames,
} from "./profiles-modal-model.js";
import {
  renderFloatingWindowExpandButton,
  renderFloatingWindowResizeHandles,
} from "../../shared/ui/gentle-window-kit.js";
import { resolveUiFontScaler } from "../settings/typography-model.js";

function stopMouseDown(_e, cx) {
  cx.stop_propagation();
}

function withAlphaHex(color, alphaHex) {
  if (typeof color !== "string") return `#f4a8b8${alphaHex}`;
  const clean = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return `${clean}${alphaHex}`;
  if (/^#[0-9a-fA-F]{8}$/.test(clean)) return `${clean.slice(0, 7)}${alphaHex}`;
  return clean;
}

function resolveEffortColor(thinking, t) {
  if (thinking === "xhigh") return t.accent ?? "#f4a8b8";
  if (thinking === "high") return t.ansi5 ?? "#c084fc";
  if (thinking === "medium") return t.working ?? t.ansi3 ?? "#f59e0b";
  if (thinking === "low" || thinking === "minimal") return t.ansi6 ?? "#38bdf8";
  return t.dim ?? "#6e6a86";
}

/**
 * Renders the centered `Perfiles` Manager dialog (`980×640`) matching
 * `gentle-shell-gpui`'s `crates/app/src/features/profiles/`:
 * - Header with title, active session badge, refresh, close
 * - Left sidebar (`232px`) listing profiles (`★` default, `en sesión` badge, Nuevo / Duplicar / Eliminar)
 * - Right route table (`Orchestrator` + all subagent roles with inline interactive Model & Effort pickers)
 * - Footer (`Limpiar de sesión`, status/dirty badge, `Predeterminado`, `Guardar`, `Cerrar`, `Usar en esta sesión`)
 */
export function renderProfilesModal(
  {
    doc = null,
    selectedProfile = null,
    sessionProfileName = null,
    availableModels = [],
    isDirty = false,
    isSaving = false,
    isApplying = false,
    statusMessage = null,
    statusTone = "muted",
    errorMessage = null,
    // Inline sidebar form ("new" | "duplicate" | null)
    sidebarMode = null,
    nameInputState = null,
    confirmDeleteName = null,
    // Inline route editor ({ role, kind: "model" | "effort" } | null)
    editingCell = null,
    modelFilterInputState = null,
    modelFilterQuery = "",
    // Apply-profile confirmation challenge from Gentle Shell (if returned)
    pendingConfirmation = null,
    sidebarScrollHandle = null,
    tableScrollHandle = null,
    focusHandle = null,
    width = null,
    height = null,
    isExpanded = false,
    isResizing = false,
    fonts = null,
  },
  t,
  {
    onSelectProfile,
    onStartNew,
    onStartDuplicate,
    onStartRename,
    onConfirmNameForm,
    onCancelNameForm,
    onRequestDelete,
    onConfirmDelete,
    onCancelDelete,
    onToggleCellEditor,
    onPickRoleModel,
    onApplyModelToAllSubagents,
    onPickRoleEffort,
    onApplyEffortToAllSubagents,
    onClearSessionProfile,
    onSave,
    onSetDefault,
    onUseInSession,
    onConfirmPendingApply,
    onDismissPendingApply,
    onRefresh,
    onKeyDown,
    onToggleExpand,
    onResizeStart,
    onResizeMove,
    onResizeEnd,
    onClose,
  } = {},
) {
  const sz = resolveUiFontScaler(fonts);
  const accent = t.accent ?? "#f4a8b8";
  const doneColor = resolveDoneColor(t);
  const warnColor = t.working ?? t.ansi3 ?? "#f59e0b";
  const dangerColor = t.blocked ?? t.ansi1 ?? "#f87171";
  const accentTint = withAlphaHex(accent, "24");
  const doneTint = withAlphaHex(doneColor, "22");
  const dangerTint = withAlphaHex(dangerColor, "22");
  const surfaceBg = t.popover ?? t.chrome ?? t.background;
  const raisedBg = t.raised ?? t.hover ?? "#2b1d2b";

  const profileNames = listProfileNames(doc);
  const activeProfile = selectedProfile && profileNames.includes(selectedProfile)
    ? selectedProfile
    : (doc?.active && profileNames.includes(doc.active) ? doc.active : (profileNames[0] ?? null));
  const defaultProfileName = doc?.active ?? null;
  const workflowCfg = activeProfile && doc?.workflow?.[activeProfile] ? doc.workflow[activeProfile] : null;
  const rows = activeProfile ? buildProfileRoleRows(doc, activeProfile, t) : [];

  const cleanFilter = typeof modelFilterQuery === "string" ? modelFilterQuery.trim().toLowerCase() : "";
  const filteredModels = (Array.isArray(availableModels) ? availableModels : []).filter((m) => {
    if (!cleanFilter) return true;
    const hay = `${m.name ?? ""} ${m.id ?? ""} ${m.provider ?? ""} ${m.qualifiedId ?? ""}`.toLowerCase();
    return cleanFilter.split(/\s+/).filter(Boolean).every((term) => hay.includes(term));
  });

  const isFloating = Number.isFinite(width) && Number.isFinite(height);
  const resizeHandles = isFloating
    ? renderFloatingWindowResizeHandles({ id: "thiscloud-profiles-modal", onResizeStart }, t)
    : [];

  // ── Header ────────────────────────────────────────────────────────
  const header = h_flex()
    .w_full()
    .min_h(52)
    .py(8)
    .flex_none()
    .px(18)
    .gap(12)
    .items_center()
    .border_b_1()
    .border_color(t.border)
    .when(isFloating, (el) => el.cursor_grab())
    .child(
      h_flex()
        .flex_1()
        .min_w(0)
        .gap(10)
        .items_center()
        .child(
          div()
            .flex_none()
            .text_color(accent)
            .child(svg("mods/thiscloud-gentle-panel/icons/layers.svg").size(18)),
        )
        .child(
          div()
            .text_size(sz(15))
            .font_semibold()
            .text_color(t.foreground)
            .child("Perfiles"),
        )
        .child(
          div()
            .truncate()
            .text_size(sz(12))
            .text_color(t.muted)
            .child("Modelos y esfuerzo por rol (orchestrator y subagentes)"),
        ),
    )
    .when(Boolean(sessionProfileName), (el) =>
      el.child(
        h_flex()
          .flex_none()
          .px(9)
          .py(3)
          .gap(5)
          .items_center()
          .rounded(8)
          .bg(doneTint)
          .child(div().size(6).rounded(3).bg(doneColor))
          .child(
            div()
              .text_size(sz(11))
              .font_medium()
              .text_color(doneColor)
              .child(`Sesión: ${sessionProfileName}`),
          ),
      ),
    )
    .child(
      div()
        .id("profiles-modal-refresh")
        .size(28)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(7)
        .cursor_pointer()
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Recargar profiles.json y catálogo de modelos")
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onRefresh?.(cx))
        .child(svg("mods/thiscloud-gentle-panel/icons/refresh-cw.svg").size(14)),
    )
    .when(typeof onToggleExpand === "function", (el) =>
      el.child(renderFloatingWindowExpandButton({ id: "profiles-modal-expand", isExpanded, onToggleExpand }, t)),
    )
    .child(
      div()
        .id("profiles-modal-close")
        .size(28)
        .flex_none()
        .flex()
        .items_center()
        .justify_center()
        .rounded(7)
        .cursor_pointer()
        .text_size(sz(16))
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Cerrar (Esc)")
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onClose?.(cx))
        .child("×"),
    );

  // ── Left Sidebar (profile list + New / Duplicate / Delete) ────────
  const sidebarList = v_flex()
    .id("profiles-sidebar-scroll")
    .flex_1()
    .min_h(0)
    .w_full()
    .overflow_y_scroll()
    .when(Boolean(sidebarScrollHandle), (el) => el.track_scroll(sidebarScrollHandle))
    .px(8)
    .py(6)
    .gap(2);

  for (const name of profileNames) {
    const isSelected = name === activeProfile;
    const isDefault = name === defaultProfileName;
    const isSession = name === sessionProfileName;
    sidebarList.child(
      h_flex()
        .id(`profiles-list-item-${name}`)
        .w_full()
        .px(10)
        .py(8)
        .gap(6)
        .items_center()
        .rounded(8)
        .cursor_pointer()
        .when(isSelected, (el) => el.bg(raisedBg))
        .hover((s) => s.bg(t.hover))
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onSelectProfile?.(name, cx))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(sz(12.5))
            .font_medium()
            .text_color(isSelected ? accent : t.foreground)
            .child(name),
        )
        .when(isDefault, (el) =>
          el.child(
            div()
              .flex_none()
              .tooltip("Predeterminado para sesiones nuevas")
              .text_color(warnColor)
              .child(svg("mods/thiscloud-gentle-panel/icons/star.svg").size(13)),
          ),
        )
        .when(isSession, (el) =>
          el.child(
            div()
              .flex_none()
              .size(7)
              .rounded(3.5)
              .bg(doneColor)
              .tooltip("Activo en esta sesión"),
          ),
        ),
    );
  }

  const sidebar = v_flex()
    .w(232)
    .flex_none()
    .h_full()
    .border_r_1()
    .border_color(t.border)
    .bg(t.chrome ?? surfaceBg)
    .child(
      h_flex()
        .w_full()
        .flex_none()
        .px(12)
        .pt(10)
        .pb(6)
        .items_center()
        .justify_between()
        .child(
          div()
            .text_size(sz(10.5))
            .font_semibold()
            .text_color(t.dim)
            .child(`PERFILES (${profileNames.length})`),
        )
        .child(
          h_flex()
            .id("profiles-btn-new")
            .px(7)
            .py(3)
            .gap(4)
            .items_center()
            .rounded(6)
            .bg(raisedBg)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onStartNew?.(cx))
            .child(div().text_color(accent).child(svg("mods/thiscloud-gentle-panel/icons/plus.svg").size(12)))
            .child(div().text_size(sz(11)).font_medium().text_color(t.foreground).child("Nuevo")),
        ),
    )
    // Inline create/duplicate input bar
    .when(Boolean(sidebarMode), (el) =>
      el.child(
        v_flex()
          .w_full()
          .flex_none()
          .px(10)
          .py(8)
          .gap(6)
          .bg(raisedBg)
          .border_t_1()
          .border_b_1()
          .border_color(t.border)
          .child(
            div()
              .text_size(sz(10.5))
              .font_semibold()
              .text_color(accent)
              .child(
                sidebarMode === "rename"
                  ? `Renombrar "${activeProfile}"`
                  : sidebarMode === "duplicate"
                    ? `Duplicar "${activeProfile}"`
                    : "Nuevo perfil",
              ),
          )
          .child(
            div()
              .w_full()
              .min_h(30)
              .py(3)
              .px(8)
              .flex()
              .items_center()
              .rounded(6)
              .border(1)
              .border_color(accent)
              .bg(t.background)
              .child(
                nameInputState
                  ? Input.new(nameInputState)
                      .flex_1()
                      .min_w(0)
                      .text_size(sz(12))
                      .text_color(t.foreground)
                      .when(Boolean(fonts?.uiFont), (inp) => inp.font_family(fonts.uiFont))
                  : div().text_size(sz(12)).text_color(t.dim).child("Nombre del perfil"),
              ),
          )
          .child(
            h_flex()
              .w_full()
              .gap(6)
              .justify_end()
              .child(
                div()
                  .id("profiles-name-cancel")
                  .px(8)
                  .py(3)
                  .rounded(6)
                  .cursor_pointer()
                  .text_size(sz(11))
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover))
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onCancelNameForm?.(cx))
                  .child("Cancelar"),
              )
              .child(
                div()
                  .id("profiles-name-confirm")
                  .px(9)
                  .py(3)
                  .rounded(6)
                  .bg(accent)
                  .cursor_pointer()
                  .text_size(sz(11))
                  .font_semibold()
                  .text_color(t.background)
                  .hover((s) => s.opacity(0.9))
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onConfirmNameForm?.(cx))
                  .child(
                    sidebarMode === "rename"
                      ? "Renombrar"
                      : sidebarMode === "duplicate"
                        ? "Duplicar"
                        : "Crear",
                  ),
              ),
          ),
      ),
    )
    .child(sidebarList)
    // Inline delete confirmation or Duplicate / Delete actions
    .child(
      confirmDeleteName
        ? v_flex()
            .w_full()
            .flex_none()
            .px(10)
            .py(8)
            .gap(6)
            .border_t_1()
            .border_color(t.border)
            .bg(dangerTint)
            .child(
              div()
                .text_size(sz(11))
                .font_medium()
                .text_color(dangerColor)
                .child(`¿Eliminar "${confirmDeleteName}"?`),
            )
            .child(
              h_flex()
                .w_full()
                .gap(6)
                .justify_end()
                .child(
                  div()
                    .id("profiles-delete-cancel")
                    .px(8)
                    .py(3)
                    .rounded(6)
                    .cursor_pointer()
                    .text_size(sz(11))
                    .text_color(t.foreground)
                    .hover((s) => s.bg(t.hover))
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onCancelDelete?.(cx))
                    .child("Cancelar"),
                )
                .child(
                  div()
                    .id("profiles-delete-confirm")
                    .px(9)
                    .py(3)
                    .rounded(6)
                    .bg(dangerColor)
                    .cursor_pointer()
                    .text_size(sz(11))
                    .font_semibold()
                    .text_color(t.background)
                    .hover((s) => s.opacity(0.9))
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onConfirmDelete?.(confirmDeleteName, cx))
                    .child("Eliminar"),
                ),
            )
        : h_flex()
            .w_full()
            .flex_none()
            .px(10)
            .py(8)
            .gap(6)
            .border_t_1()
            .border_color(t.border)
            .child(
              h_flex()
                .id("profiles-btn-rename")
                .flex_1()
                .px(6)
                .py(5)
                .gap(4)
                .items_center()
                .justify_center()
                .rounded(7)
                .bg(raisedBg)
                .when(Boolean(activeProfile), (el) =>
                  el
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover))
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onStartRename?.(activeProfile, cx)),
                )
                .tooltip("Renombrar perfil seleccionado")
                .child(div().text_color(t.muted).child(svg("mods/thiscloud-gentle-panel/icons/edit.svg").size(12)))
                .child(div().text_size(sz(10.5)).text_color(activeProfile ? t.foreground : t.dim).child("Renombrar")),
            )
            .child(
              h_flex()
                .id("profiles-btn-duplicate")
                .flex_1()
                .px(6)
                .py(5)
                .gap(4)
                .items_center()
                .justify_center()
                .rounded(7)
                .bg(raisedBg)
                .when(Boolean(activeProfile), (el) =>
                  el
                    .cursor_pointer()
                    .hover((s) => s.bg(t.hover))
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onStartDuplicate?.(activeProfile, cx)),
                )
                .tooltip("Duplicar perfil seleccionado")
                .child(div().text_color(t.muted).child(svg("mods/thiscloud-gentle-panel/icons/copy-content.svg").size(12)))
                .child(div().text_size(sz(10.5)).text_color(activeProfile ? t.foreground : t.dim).child("Duplicar")),
            )
            .child(
              h_flex()
                .id("profiles-btn-delete")
                .size(28)
                .flex_none()
                .items_center()
                .justify_center()
                .rounded(7)
                .bg(raisedBg)
                .when(Boolean(activeProfile && profileNames.length > 1), (el) =>
                  el
                    .cursor_pointer()
                    .hover((s) => s.bg(dangerTint))
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onRequestDelete?.(activeProfile, cx)),
                )
                .tooltip("Eliminar perfil seleccionado")
                .child(
                  div()
                    .text_color(activeProfile && profileNames.length > 1 ? dangerColor : t.dim)
                    .child(svg("mods/thiscloud-gentle-panel/icons/trash.svg").size(12)),
                ),
            ),
    );

  // ── Right Panel (Selected profile summary + editable route table) ─
  const tableScroll = v_flex()
    .id("profiles-table-scroll")
    .flex_1()
    .min_h(0)
    .w_full()
    .overflow_y_scroll()
    .when(Boolean(tableScrollHandle), (el) => el.track_scroll(tableScrollHandle))
    .px(16)
    .py(6)
    .gap(2);

  for (const row of rows) {
    const isEditingModel = editingCell?.role === row.role && editingCell?.kind === "model";
    const isEditingEffort = editingCell?.role === row.role && editingCell?.kind === "effort";
    const effortColor = resolveEffortColor(row.thinking, t);

    tableScroll.child(
      v_flex()
        .id(`profiles-role-wrap-${row.role}`)
        .w_full()
        .rounded(8)
        .when(row.isOrchestrator, (el) => el.bg(raisedBg).mb(4))
        .child(
          h_flex()
            .id(`profiles-role-row-${row.role}`)
            .w_full()
            .px(10)
            .py(7)
            .gap(10)
            .items_center()
            .rounded(8)
            .hover((s) => s.bg(t.hover))
            // Agent column
            .child(
              h_flex()
                .w(180)
                .flex_none()
                .gap(6)
                .items_center()
                .child(
                  div()
                    .truncate()
                    .text_size(sz(12.5))
                    .when(row.isOrchestrator, (el) => el.font_semibold())
                    .text_color(row.isOrchestrator ? accent : t.foreground)
                    .child(row.label),
                ),
            )
            // Model interactive cell
            .child(
              h_flex()
                .id(`profiles-cell-model-${row.role}`)
                .flex_1()
                .min_w(0)
                .px(8)
                .py(4)
                .gap(7)
                .items_center()
                .rounded(7)
                .border(1)
                .border_color(isEditingModel ? accent : t.border)
                .bg(isEditingModel ? raisedBg : t.background)
                .cursor_pointer()
                .hover((s) => s.border_color(accent))
                .tooltip(`Cambiar modelo de ${row.label}`)
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onToggleCellEditor?.(row.role, "model", cx))
                .child(div().size(7).rounded(3.5).flex_none().bg(row.providerColor))
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .truncate()
                    .text_size(sz(12))
                    .text_color(row.model ? t.foreground : t.dim)
                    .child(row.modelDisplay),
                )
                .child(div().text_size(sz(10)).text_color(t.dim).child(isEditingModel ? "▴" : "▾")),
            )
            // Effort interactive cell
            .child(
              h_flex()
                .id(`profiles-cell-effort-${row.role}`)
                .w(104)
                .flex_none()
                .px(8)
                .py(4)
                .gap(5)
                .items_center()
                .justify_between()
                .rounded(7)
                .border(1)
                .border_color(isEditingEffort ? accent : t.border)
                .bg(isEditingEffort ? raisedBg : t.background)
                .cursor_pointer()
                .hover((s) => s.border_color(accent))
                .tooltip(`Cambiar esfuerzo de ${row.label}`)
                .on_mouse_down("left", stopMouseDown)
                .on_click((_e, cx) => onToggleCellEditor?.(row.role, "effort", cx))
                .child(
                  div()
                    .text_size(sz(11.5))
                    .font_medium()
                    .text_color(effortColor)
                    .child(row.thinkingDisplay),
                )
                .child(div().text_size(sz(10)).text_color(t.dim).child(isEditingEffort ? "▴" : "▾")),
            ),
        )
        // Inline Model selector drawer for this row
        .when(isEditingModel, (wrap) =>
          wrap.child(
            v_flex()
              .id(`profiles-inline-model-picker-${row.role}`)
              .mx(10)
              .mb(8)
              .p(8)
              .gap(6)
              .rounded(9)
              .border(1)
              .border_color(accent)
              .bg(t.background)
              .child(
                h_flex()
                  .w_full()
                  .gap(8)
                  .items_center()
                  .child(
                    h_flex()
                      .flex_1()
                      .min_h(28)
                      .py(2)
                      .px(8)
                      .gap(6)
                      .items_center()
                      .rounded(6)
                      .border(1)
                      .border_color(t.border)
                      .bg(surfaceBg)
                      .child(div().text_color(t.dim).child(svg("mods/thiscloud-gentle-panel/icons/search.svg").size(12)))
                      .child(
                        modelFilterInputState
                          ? Input.new(modelFilterInputState)
                              .flex_1()
                              .min_w(0)
                              .text_size(sz(11.5))
                              .text_color(t.foreground)
                              .when(Boolean(fonts?.uiFont), (inp) => inp.font_family(fonts.uiFont))
                          : div().text_size(sz(11.5)).text_color(t.dim).child("Filtrar modelos..."),
                      ),
                  )
                  .child(
                    div()
                      .id(`profiles-model-inherit-${row.role}`)
                      .px(8)
                      .py(4)
                      .rounded(6)
                      .bg(raisedBg)
                      .cursor_pointer()
                      .text_size(sz(11))
                      .text_color(t.muted)
                      .hover((s) => s.bg(t.hover).text_color(t.foreground))
                      .on_mouse_down("left", stopMouseDown)
                      .on_click((_e, cx) => onPickRoleModel?.(activeProfile, row.role, "", cx))
                      .child("Heredar"),
                  )
                  .when(!row.isOrchestrator && Boolean(row.model), (el) =>
                    el.child(
                      div()
                        .id(`profiles-model-apply-all-${row.role}`)
                        .px(8)
                        .py(4)
                        .rounded(6)
                        .bg(accentTint)
                        .cursor_pointer()
                        .text_size(sz(11))
                        .font_medium()
                        .text_color(accent)
                        .hover((s) => s.opacity(0.9))
                        .on_mouse_down("left", stopMouseDown)
                        .on_click((_e, cx) => onApplyModelToAllSubagents?.(activeProfile, row.model, cx))
                        .child("Aplicar a todos los subagentes"),
                    ),
                  ),
              )
              .child(
                v_flex()
                  .id(`profiles-model-list-${row.role}`)
                  .w_full()
                  .max_h(168)
                  .overflow_y_scroll()
                  .gap(2)
                  .children(
                    filteredModels.slice(0, 80).map((m, idx) => {
                      const isCurrent = m.qualifiedId === row.model;
                      const dotColor = resolveProviderColor(m.provider, t);
                      return h_flex()
                        .id(`profiles-model-choice-${row.role}-${idx}`)
                        .w_full()
                        .px(8)
                        .py(5)
                        .gap(7)
                        .items_center()
                        .rounded(6)
                        .cursor_pointer()
                        .when(isCurrent, (el) => el.bg(raisedBg))
                        .hover((s) => s.bg(t.hover))
                        .on_mouse_down("left", stopMouseDown)
                        .on_click((_e, cx) => onPickRoleModel?.(activeProfile, row.role, m.qualifiedId, cx))
                        .child(div().size(6).rounded(3).flex_none().bg(dotColor))
                        .child(
                          div()
                            .flex_1()
                            .min_w(0)
                            .truncate()
                            .text_size(sz(11.5))
                            .when(isCurrent, (el) => el.font_medium())
                            .text_color(isCurrent ? accent : t.foreground)
                            .child(`${m.name}  ·  ${m.qualifiedId}`),
                        )
                        .when(Boolean(m.contextBadge), (el) =>
                          el.child(div().text_size(sz(10)).text_color(t.dim).child(m.contextBadge)),
                        )
                        .when(isCurrent, (el) =>
                          el.child(div().text_color(accent).child(svg("mods/thiscloud-gentle-panel/icons/check.svg").size(12))),
                        );
                    }),
                  ),
              ),
          ),
        )
        // Inline Effort pill selector for this row
        .when(isEditingEffort, (wrap) =>
          wrap.child(
            h_flex()
              .id(`profiles-inline-effort-picker-${row.role}`)
              .mx(10)
              .mb(8)
              .p(8)
              .gap(6)
              .flex_wrap()
              .items_center()
              .rounded(9)
              .border(1)
              .border_color(accent)
              .bg(t.background)
              .children(
                PROFILE_EFFORT_OPTIONS.map((opt) => {
                  const isCurrent = row.thinking === opt.id;
                  return div()
                    .id(`profiles-effort-choice-${row.role}-${opt.id}`)
                    .px(9)
                    .py(4)
                    .rounded(7)
                    .cursor_pointer()
                    .bg(isCurrent ? accent : raisedBg)
                    .text_size(sz(11.5))
                    .font_medium()
                    .text_color(isCurrent ? t.background : resolveEffortColor(opt.id, t))
                    .hover((s) => s.opacity(0.9))
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onPickRoleEffort?.(activeProfile, row.role, opt.id, cx))
                    .child(opt.label);
                }),
              )
              .when(!row.isOrchestrator, (el) =>
                el.child(
                  div()
                    .id(`profiles-effort-apply-all-${row.role}`)
                    .ml(6)
                    .px(8)
                    .py(4)
                    .rounded(7)
                    .bg(accentTint)
                    .cursor_pointer()
                    .text_size(sz(11))
                    .font_medium()
                    .text_color(accent)
                    .hover((s) => s.opacity(0.9))
                    .on_mouse_down("left", stopMouseDown)
                    .on_click((_e, cx) => onApplyEffortToAllSubagents?.(activeProfile, row.thinking, cx))
                    .child("Aplicar a todos los subagentes"),
                ),
              ),
          ),
        ),
    );
  }

  const rightPanel = v_flex()
    .flex_1()
    .min_w(0)
    .h_full()
    // Profile detail sub-header
    .child(
      h_flex()
        .w_full()
        .flex_none()
        .px(16)
        .py(10)
        .gap(8)
        .items_center()
        .border_b_1()
        .border_color(t.border)
        .child(
          div()
            .text_size(sz(14))
            .font_semibold()
            .text_color(t.foreground)
            .child(activeProfile || "Sin perfil seleccionado"),
        )
        .when(Boolean(activeProfile), (el) =>
          el.child(
            div()
              .id("profiles-header-rename-btn")
              .size(24)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .rounded(6)
              .cursor_pointer()
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .tooltip(`Renombrar "${activeProfile}"`)
              .on_mouse_down("left", stopMouseDown)
              .on_click((_e, cx) => onStartRename?.(activeProfile, cx))
              .child(svg("mods/thiscloud-gentle-panel/icons/edit.svg").size(13)),
          ),
        )
        .when(Boolean(activeProfile && activeProfile === defaultProfileName), (el) =>
          el.child(
            div()
              .px(7)
              .py(2)
              .rounded(6)
              .bg(withAlphaHex(warnColor, "22"))
              .text_size(sz(10.5))
              .font_medium()
              .text_color(warnColor)
              .child("★ Predeterminado"),
          ),
        )
        .when(Boolean(activeProfile && activeProfile === sessionProfileName), (el) =>
          el.child(
            div()
              .px(7)
              .py(2)
              .rounded(6)
              .bg(doneTint)
              .text_size(sz(10.5))
              .font_medium()
              .text_color(doneColor)
              .child("En esta sesión"),
          ),
        )
        .child(div().flex_1())
        .when(Boolean(workflowCfg), (el) =>
          el.child(
            div()
              .text_size(sz(11))
              .text_color(t.dim)
              .child(
                `${workflowCfg.orchestratorMode || "organic"}${workflowCfg.controlledEngineering ? " · controlled" : ""}`,
              ),
          ),
        ),
    )
    // Optional Gentle Shell apply confirmation challenge banner
    .when(Boolean(pendingConfirmation), (el) =>
      el.child(
        v_flex()
          .w_full()
          .flex_none()
          .px(16)
          .py(10)
          .gap(6)
          .bg(withAlphaHex(warnColor, "1e"))
          .border_b_1()
          .border_color(warnColor)
          .child(
            div()
              .text_size(sz(12))
              .font_semibold()
              .text_color(warnColor)
              .child(pendingConfirmation.title || "Confirmar aplicación del perfil"),
          )
          .child(
            div()
              .text_size(sz(11.5))
              .text_color(t.foreground)
              .child(pendingConfirmation.message || "Gentle Shell requiere confirmación para aplicar este perfil."),
          )
          .child(
            h_flex()
              .gap(8)
              .justify_end()
              .child(
                div()
                  .id("profiles-confirm-dismiss")
                  .px(10)
                  .py(4)
                  .rounded(7)
                  .cursor_pointer()
                  .text_size(sz(11.5))
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover))
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onDismissPendingApply?.(cx))
                  .child("Cancelar"),
              )
              .child(
                div()
                  .id("profiles-confirm-apply")
                  .px(12)
                  .py(4)
                  .rounded(7)
                  .bg(warnColor)
                  .cursor_pointer()
                  .text_size(sz(11.5))
                  .font_semibold()
                  .text_color(t.background)
                  .hover((s) => s.opacity(0.9))
                  .on_mouse_down("left", stopMouseDown)
                  .on_click((_e, cx) => onConfirmPendingApply?.(pendingConfirmation, cx))
                  .child("Confirmar y aplicar"),
              ),
          ),
      ),
    )
    // Column headers
    .child(
      h_flex()
        .w_full()
        .flex_none()
        .px(26)
        .py(7)
        .gap(10)
        .items_center()
        .border_b_1()
        .border_color(t.border)
        .child(div().w(180).flex_none().text_size(sz(10.5)).font_semibold().text_color(t.dim).child("AGENTE"))
        .child(div().flex_1().text_size(sz(10.5)).font_semibold().text_color(t.dim).child("MODELO"))
        .child(div().w(104).flex_none().text_size(sz(10.5)).font_semibold().text_color(t.dim).child("ESFUERZO")),
    )
    .child(
      errorMessage && !doc
        ? v_flex()
            .flex_1()
            .items_center()
            .justify_center()
            .p(24)
            .gap(6)
            .child(div().text_size(sz(13)).font_semibold().text_color(dangerColor).child("No se pudo leer profiles.json"))
            .child(div().text_size(sz(11.5)).text_color(t.muted).child(errorMessage))
        : tableScroll,
    );

  // ── Footer ────────────────────────────────────────────────────────
  const footerToneColor = statusTone === "error"
    ? dangerColor
    : statusTone === "success"
      ? doneColor
      : statusTone === "warning"
        ? warnColor
        : t.muted;

  const footer = h_flex()
    .w_full()
    .min_h(56)
    .py(8)
    .flex_none()
    .px(16)
    .gap(8)
    .items_center()
    .border_t_1()
    .border_color(t.border)
    .bg(t.chrome ?? surfaceBg)
    .child(
      div()
        .id("profiles-btn-clear-session")
        .px(10)
        .py(6)
        .rounded(8)
        .border(1)
        .border_color(t.border)
        .cursor_pointer()
        .text_size(sz(12))
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip("Quitar el perfil fijado en esta sesión")
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onClearSessionProfile?.(cx))
        .child("Limpiar de sesión"),
    )
    .when(Boolean(isDirty), (el) =>
      el.child(
        div()
          .px(8)
          .py(3)
          .rounded(7)
          .bg(withAlphaHex(warnColor, "22"))
          .text_size(sz(11))
          .font_medium()
          .text_color(warnColor)
          .child("Sin guardar"),
      ),
    )
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_size(sz(11.5))
        .text_color(footerToneColor)
        .child(statusMessage || (errorMessage ?? "")),
    )
    .child(
      div()
        .id("profiles-btn-default")
        .px(11)
        .py(6)
        .rounded(8)
        .border(1)
        .border_color(t.border)
        .when(Boolean(activeProfile && activeProfile !== defaultProfileName && !isSaving), (el) =>
          el
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onSetDefault?.(activeProfile, cx)),
        )
        .text_size(sz(12))
        .text_color(activeProfile && activeProfile !== defaultProfileName ? t.foreground : t.dim)
        .child("Predeterminado"),
    )
    .child(
      div()
        .id("profiles-btn-save")
        .px(12)
        .py(6)
        .rounded(8)
        .border(1)
        .border_color(isDirty ? accent : t.border)
        .bg(isDirty ? accentTint : raisedBg)
        .when(Boolean(doc && isDirty && !isSaving), (el) =>
          el
            .cursor_pointer()
            .hover((s) => s.opacity(0.9))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onSave?.(cx)),
        )
        .text_size(sz(12))
        .font_medium()
        .text_color(isDirty ? accent : t.dim)
        .child(isSaving ? "Guardando…" : "Guardar"),
    )
    .child(
      div()
        .id("profiles-btn-close")
        .px(11)
        .py(6)
        .rounded(8)
        .cursor_pointer()
        .text_size(sz(12))
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stopMouseDown)
        .on_click((_e, cx) => onClose?.(cx))
        .child("Cerrar"),
    )
    .child(
      h_flex()
        .id("profiles-btn-use-session")
        .px(14)
        .py(6)
        .gap(6)
        .items_center()
        .rounded(8)
        .bg(activeProfile ? accent : raisedBg)
        .when(Boolean(activeProfile && !isApplying), (el) =>
          el
            .cursor_pointer()
            .hover((s) => s.opacity(0.9))
            .on_mouse_down("left", stopMouseDown)
            .on_click((_e, cx) => onUseInSession?.(activeProfile, cx)),
        )
        .child(
          div()
            .text_color(activeProfile ? t.background : t.dim)
            .child(svg("mods/thiscloud-gentle-panel/icons/check.svg").size(13)),
        )
        .child(
          div()
            .text_size(sz(12))
            .font_semibold()
            .text_color(activeProfile ? t.background : t.dim)
            .child(isApplying ? "Aplicando…" : "Usar en esta sesión"),
        ),
    );

  return v_flex()
    .id("thiscloud-profiles-modal")
    .relative()
    .when(isFloating, (el) => el.w(width).h(height).min_h(0))
    .when(!isFloating, (el) => el.size_full())
    .rounded(14)
    .border(1)
    .border_color(isResizing ? accent : t.border)
    .bg(surfaceBg)
    .shadow_2xl()
    .overflow_hidden()
    .when(Boolean(fonts?.uiFont), (el) => el.font_family(fonts.uiFont))
    .when(Boolean(focusHandle), (el) => el.track_focus(focusHandle))
    .on_key_down((e, cx) => onKeyDown?.(e, cx))
    .when(typeof onResizeMove === "function", (el) => el.on_window_mouse_move((e, cx) => onResizeMove(e, cx)))
    .when(typeof onResizeEnd === "function", (el) => el.on_window_mouse_up("left", (_e, cx) => onResizeEnd(cx)))
    .child(header)
    .child(
      h_flex()
        .flex_1()
        .min_h(0)
        .w_full()
        .when(isFloating, (el) => el.on_mouse_down("left", stopMouseDown))
        .child(sidebar)
        .child(rightPanel),
    )
    .child(
      div()
        .w_full()
        .flex_none()
        .when(isFloating, (el) => el.on_mouse_down("left", stopMouseDown))
        .child(footer),
    )
    .when(resizeHandles.length > 0, (el) => el.children(resizeHandles));
}
