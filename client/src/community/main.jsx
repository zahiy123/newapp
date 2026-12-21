// THE COMMUNITY's OWN entry (Stage 6.0, owner 2026-12-20) — NOT the app's entry (src/main.jsx / App.jsx are not
// touched): it mounts the community's routes /community and /co-training by itself. Today it is opened only by the
// UI preview (harness/community/index.html). Wiring these routes into the app is a later step that needs the
// owner's approval (it would change the app's App.jsx — the IRON LAW: stop and ask first).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import CommunityHome from './CommunityHome';
import CoTrainingScreen from './coTraining/CoTrainingScreen';
import SportsPreview from './SportsPreview';
import FriendsPreview from './FriendsPreview';
import ChatPreview from './ChatPreview';
import CardPreview from './CardPreview';
import InvitesPreview from './InvitesPreview';
import { ForumTopics, ForumTopic } from './ForumPreview';
import ModerationScreen from './ModerationScreen';
import RoomScreen from './room/RoomScreen';
import PitchScreen from './pitch/PitchScreen';
import '../index.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthProvider>
      <HashRouter>
        <Routes>
          <Route path="/community" element={<CommunityHome />} />
          <Route path="/co-training" element={<CoTrainingScreen />} />
          <Route path="/sports" element={<SportsPreview />} />
          <Route path="/friends" element={<FriendsPreview />} />
          <Route path="/chat/:uid" element={<ChatPreview />} />
          <Route path="/card" element={<CardPreview />} />
          <Route path="/invites" element={<InvitesPreview />} />
          <Route path="/forum" element={<ForumTopics />} />
          <Route path="/forum/:topicId" element={<ForumTopic />} />
          <Route path="/moderation" element={<ModerationScreen />} />
          <Route path="/room" element={<RoomScreen />} />
          <Route path="/pitch" element={<PitchScreen />} />
          <Route path="*" element={<Navigate to="/community" replace />} />
        </Routes>
      </HashRouter>
    </AuthProvider>
  </StrictMode>,
);
