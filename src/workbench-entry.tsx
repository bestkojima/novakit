import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import { WorkbenchApp } from "./workbench/workbench-app"

createRoot(document.getElementById("root")!).render(
  <StrictMode><WorkbenchApp /></StrictMode>,
)
