import { createApiClient } from "./apiClient.js";
import { Workbench } from "../features/design-workbench/Workbench.jsx";

const api = createApiClient();

export function App() {
  return <Workbench api={api} />;
}
