/**
 * GGT Viewer - Utility Functions
 * 
 * Helper functions extracted from App.tsx.
 */

/**
 * Check if target element is editable (for keyboard event filtering)
 */
export const isEditableTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
};
