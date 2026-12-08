import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "katex/dist/katex.min.css"
import "./index.css"
import { ComponentGallery } from "./components/component-gallery"

createRoot(document.getElementById("root")!).render(
  <StrictMode><ComponentGallery /></StrictMode>,
)
