import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";

export function Command({ label, text }: { label: string; text: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied");
    } catch {
      toast("It couldn’t be copied. Select the command and copy it yourself.", "error");
    }
  }
  return (
    <div className="command">
      <h3>{label}</h3>
      <div className="command-line">
        <code>{text}</code>
        <button
          type="button"
          className="icon-btn"
          aria-label={`Copy the command for ${label}`}
          onClick={copy}
        >
          <Icon name="copy" size={16} />
        </button>
      </div>
    </div>
  );
}
