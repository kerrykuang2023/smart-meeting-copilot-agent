import "@/App.css";
import { Layout } from "@/components/Layout";
import { GuestJoinPage } from "@/pages/GuestJoinPage";
import { HostJoinPage } from "@/pages/HostJoinPage";
import { HomePage } from "@/pages/HomePage";
import { BrowserRouter, Route, Routes } from "react-router-dom";

export default function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/join/:meetingId/host" element={<HostJoinPage />} />
          <Route path="/join/:meetingId" element={<GuestJoinPage />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
