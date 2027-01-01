"use client";

import { useRef, useState, type ReactNode } from "react";
import { GripVertical } from "lucide-react";
import { rescheduleAppointment } from "@/features/appointments/reschedule-actions";

type Target = { staffId: string; name: string; time: string };
export function GridMove({
  id,
  version,
  date,
  description,
  children,
}: {
  id: string;
  version: number;
  date: string;
  description: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const dragging = useRef(false);
  function choose(element: EventTarget) {
    if (!(element instanceof Element)) return;
    const slot = element.closest<HTMLButtonElement>("button[data-slot]");
    if (!slot) return;
    const { staff, name, slot: time } = slot.dataset;
    if (staff && name && time) {
      setTarget({ staffId: staff, name, time });
      dialog.current?.showModal();
    }
  }
  const handle = {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      dragging.current = true;
      e.dataTransfer.setData("text/plain", "Move booking");
      e.dataTransfer.effectAllowed = "move";
    },
    onDragEnd: () => {
      dragging.current = false;
    },
  };
  return (
    <div
      className="move-board"
      onClick={(e) => choose(e.target)}
      onDragOver={(e) => {
        if (
          dragging.current &&
          e.target instanceof Element &&
          e.target.closest("[data-slot]")
        )
          e.preventDefault();
      }}
      onDrop={(e) => {
        if (dragging.current) {
          e.preventDefault();
          dragging.current = false;
          choose(e.target);
        }
      }}
    >
      <div className="move-strip">
        <div className="move-handle" {...handle}>
          <GripVertical size={20} aria-hidden />
          {description}
        </div>
        <p>
          Drag this booking onto an open time, or select a time to review the
          move.
        </p>
      </div>
      {children}
      <dialog
        className="move-dialog"
        ref={dialog}
        aria-label="Review appointment move"
      >
        <h2>Move appointment?</h2>
        <p>From {description}</p>
        {target && (
          <form
            action={rescheduleAppointment.bind(
              null,
              id,
              date,
              target.staffId,
              version,
            )}
          >
            <p>
              To{" "}
              <strong>
                {target.name} · {date} at {target.time}
              </strong>
            </p>
            <input type="hidden" name="startTime" value={target.time} />
            <div className="calendar-nav">
              <button
                type="button"
                className="booking-link"
                onClick={() => dialog.current?.close()}
              >
                Cancel
              </button>
              <button className="workspace-primary" type="submit">
                Confirm move
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
