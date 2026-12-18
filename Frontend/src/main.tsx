import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { UserProvider } from "./context/UserProvider";
import { AuthProvider } from "./context/AuthProvider";
import { JobProvider } from "./context/DataProvider";
import { CandidateProvider } from "./context/CandidatesProvider";
import { ClientsProvider } from "./context/ClientsProvider";
import { SessionProvider } from "./context/SessionProvider";

const root = createRoot(document.getElementById("root")!);
if (import.meta.env.VITE_ESIGN_ENABLED === "true" && ["/sign", "/verify"].includes(location.pathname)) {
  const link = location.hash.slice(1);
  history.replaceState(null, "", location.pathname);
  import("./esign/Public").then(({default: Public}) => root.render(<Public link={link} />));
} else root.render(
  <StrictMode>
    <AuthProvider>
      <UserProvider>
        <JobProvider>
          <CandidateProvider>
            <ClientsProvider>
              <SessionProvider>
                <App />
              </SessionProvider>
            </ClientsProvider>
          </CandidateProvider>
        </JobProvider>
      </UserProvider>
    </AuthProvider>
  </StrictMode>
);
