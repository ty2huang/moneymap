import type { CategoryBook } from "@moneymap/client/categories/book";
import type { Category } from "@moneymap/client/data/model";
import { iconNamed } from "@moneymap/client/look/icons";
import type { MouseEvent, ReactNode } from "react";
import { menuButton } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { type Place, useSortable } from "../ui/useSortable";
import { AddSubcategory } from "./AddSubcategory";
import type { View } from "./look";

export interface CategoryActions {
  onOpenMenu: (id: string, anchor: Element, at?: { x: number; y: number }) => void;
  onMove: (id: string, to: Place) => void;
  onUnhide: (category: Category) => void;
  onAddSub: (category: Category, name: string) => void;
  onAddingChange: (id: string | null) => void;
  onCollapse: (ids: string[], isCollapsed: boolean) => void;
}

interface Shared {
  book: CategoryBook;
  canEdit: boolean;
  canReorder: boolean;
  // Those on screen.
  subsOf: (category: Category) => Category[];
  // The category whose field for adding a subcategory is open.
  addingTo: string | null;
  actions: CategoryActions;
}

function openAtPointer(e: MouseEvent, id: string, { onOpenMenu }: CategoryActions) {
  const button = menuButton(id);
  if (!button) return;
  e.preventDefault();
  // The category's row is around its subcategories, and would open its own.
  e.stopPropagation();
  onOpenMenu(id, button, { x: e.clientX, y: e.clientY });
}

interface Props extends Shared {
  categories: Category[];
  view: View;
  // The ids of those closed in the list view.
  collapsed: string[];
}

export function CategoryList({ categories, view, collapsed, ...shared }: Props) {
  const { canReorder, actions } = shared;
  const { order, draggedId, onPointerDown } = useSortable({
    ids: categories.map((x) => x.id),
    hasGrips: true,
    onDrop: actions.onMove,
  });
  const Contents = view === "list" ? ListContents : PillContents;
  return (
    <div className="cat-list" {...(canReorder && { onPointerDown })}>
      {order.map((id) => {
        const category = shared.book.get(id);
        if (!category) return null;
        const classes = [
          "cat-row",
          view === "list" && "cat-group",
          category.hidden && "is-hidden",
          id === draggedId && "is-lifted",
        ];
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: the button in it opens the same menu.
          <div
            key={id}
            className={classes.filter(Boolean).join(" ")}
            data-item={id}
            onContextMenu={(e) => openAtPointer(e, id, actions)}
          >
            {canReorder && <Grip />}
            <Contents {...shared} category={category} isOpen={!collapsed.includes(id)} />
          </div>
        );
      })}
    </div>
  );
}

type ContentsProps = Shared & { category: Category; isOpen: boolean };

function PillContents(props: ContentsProps) {
  const { category, canEdit, actions } = props;
  const subs = props.subsOf(category);
  const isSortable = props.canReorder && !category.hidden;
  const { order, draggedId, onPointerDown } = useSortable({
    ids: subs.map((x) => x.id),
    hasGrips: false,
    onDrop: actions.onMove,
  });
  return (
    <>
      <div className="cat-name">
        <CategoryIcon category={category} />
        <h3>{category.name}</h3>
        <Badges item={category} />
      </div>
      {subs.length || canEdit || props.addingTo === category.id ? (
        <ul
          className="chips"
          aria-label={`Subcategories of ${category.name}`}
          {...(isSortable && { onPointerDown })}
        >
          {order.map((id) => {
            const sub = props.book.get(id);
            if (!sub) return null;
            const chip = `chip ${sub.builtin ? "" : "chip-custom"} ${sub.hidden ? "is-hidden" : ""}`;
            const label = (
              <>
                {sub.hidden && <Icon name="eyeOff" size={13} />}
                {sub.name}
                {!sub.builtin && <span className="sr-only">, custom</span>}
                {sub.hidden && <span className="sr-only">, hidden</span>}
              </>
            );
            return (
              <li
                key={id}
                className={`chip-item ${id === draggedId ? "is-lifted" : ""}`}
                data-item={id}
                onContextMenu={(e) => openAtPointer(e, id, actions)}
              >
                <button
                  type="button"
                  className={chip}
                  data-menu-for={id}
                  aria-haspopup="menu"
                  onClick={(e) => actions.onOpenMenu(id, e.currentTarget)}
                >
                  {label}
                </button>
              </li>
            );
          })}
          <LastControl {...props} label="Add" />
        </ul>
      ) : (
        <span className="chips muted">No subcategories</span>
      )}
      <MenuButton item={category} actions={actions} className="cat-menu" />
    </>
  );
}

function ListContents(props: ContentsProps) {
  const { category, canEdit, isOpen, actions } = props;
  const subs = props.subsOf(category);
  const isSortable = props.canReorder && !category.hidden;
  const { order, draggedId, onPointerDown } = useSortable({
    ids: subs.map((x) => x.id),
    hasGrips: true,
    onDrop: actions.onMove,
  });
  return (
    <>
      <div className="cat-head">
        <h3>
          <button
            type="button"
            className="cat-toggle"
            aria-expanded={isOpen}
            onClick={() => actions.onCollapse([category.id], isOpen)}
          >
            <Icon name="chevronRight" size={16} className="cat-chevron" />
            <CategoryIcon category={category} />
            <span>{category.name}</span>
            <Badges item={category} />
            <span className="count-pill">
              {subs.length}
              <span className="sr-only">
                {subs.length === 1 ? " subcategory" : " subcategories"}
              </span>
            </span>
          </button>
        </h3>
        <MenuButton item={category} actions={actions} className="cat-menu" />
      </div>
      {isOpen && (
        <ul
          className="sub-list"
          aria-label={`Subcategories of ${category.name}`}
          {...(isSortable && { onPointerDown })}
        >
          {order.map((id) => {
            const sub = props.book.get(id);
            if (!sub) return null;
            const classes = `${sub.hidden ? "is-hidden" : ""} ${id === draggedId ? "is-lifted" : ""}`;
            return (
              <li
                key={id}
                className={`sub-row ${classes}`}
                data-item={id}
                onContextMenu={(e) => openAtPointer(e, id, actions)}
              >
                {isSortable && <Grip />}
                <span className="sub-name">{sub.name}</span>
                <Badges item={sub} />
                <MenuButton item={sub} actions={actions} />
              </li>
            );
          })}
          {!subs.length && !canEdit && props.addingTo !== category.id && (
            <li className="muted">No subcategories</li>
          )}
          <LastControl {...props} label="Add subcategory" />
        </ul>
      )}
    </>
  );
}

function LastControl({
  category,
  book,
  canEdit,
  addingTo,
  actions,
  label,
}: ContentsProps & { label: string }): ReactNode {
  const isAdding = addingTo === category.id;
  if (!canEdit && (!isAdding || category.hidden)) return null;
  if (category.hidden) {
    return (
      <li>
        <button
          type="button"
          className="chip chip-add"
          aria-label={`Unhide ${category.name}`}
          onClick={() => actions.onUnhide(category)}
        >
          <Icon name="eye" size={14} /> Unhide
        </button>
      </li>
    );
  }
  return (
    <AddSubcategory
      category={category}
      book={book}
      label={label}
      isOpen={isAdding}
      canEdit={canEdit}
      onOpenChange={(isOpen) => actions.onAddingChange(isOpen ? category.id : null)}
      onAdd={(name) => actions.onAddSub(category, name)}
    />
  );
}

const Grip = () => (
  <span className="grip" aria-hidden="true">
    <Icon name="grip" size={16} />
  </span>
);

const CategoryIcon = ({ category }: { category: Category }) => (
  <span className={`group-icon ${category.builtin ? "" : "is-custom"}`}>
    <Icon name={iconNamed(category.icon)} size={16} />
  </span>
);

const Badges = ({ item }: { item: Category }) => (
  <>
    {!item.builtin && <span className="badge badge-custom">Custom</span>}
    {item.hidden && <span className="badge badge-outline">Hidden</span>}
  </>
);

interface MenuButtonProps {
  item: Category;
  actions: CategoryActions;
  className?: string;
}

const MenuButton = ({ item, actions, className = "" }: MenuButtonProps) => (
  <button
    type="button"
    className={`icon-btn ${className}`}
    data-menu-for={item.id}
    aria-label={`Actions for ${item.name}`}
    aria-haspopup="menu"
    onClick={(e) => actions.onOpenMenu(item.id, e.currentTarget)}
  >
    <Icon name="more" />
  </button>
);
