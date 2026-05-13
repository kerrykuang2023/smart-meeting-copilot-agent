import "@/App.css";
import MeetingDetailPage from "@/pages/MeetingDetailPage";
import MeetingListPage from "@/pages/MeetingListPage";
import { BrowserRouter, Route, Routes } from "react-router-dom";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<MeetingListPage />} />
        <Route path="/meetings/:meetingId" element={<MeetingDetailPage />} />
      </Routes>
    </BrowserRouter>
  );
}
