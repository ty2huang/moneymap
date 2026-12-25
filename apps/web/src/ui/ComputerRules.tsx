import { Icon } from "./Icon";

// Which computer MoneyMap Server belongs on. Nobody can reach the records while it's off or away.
export const ComputerRules = () => (
  <div className="computer-rules">
    <strong>Use a computer that</strong>
    <ul>
      <li>
        <Icon name="power" /> Is always on and online
      </li>
      <li>
        <Icon name="wifi" /> Never leaves your home Wi-Fi
      </li>
    </ul>
  </div>
);
