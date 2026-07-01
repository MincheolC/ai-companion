-- CreateIndex
CREATE UNIQUE INDEX "conversation_messages_conversation_id_event_id_key" ON "conversation_messages"("conversation_id", "event_id");
