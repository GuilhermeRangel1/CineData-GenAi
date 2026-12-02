"""Casos de uso do histórico privado de conversas."""

import logging
from datetime import datetime
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.conversations.models import ChatConversation, ChatMessage
from app.conversations.schemas import (
    ConversationCreate,
    ConversationDetail,
    ConversationMessageRead,
    ConversationMessagesAppend,
    ConversationRead,
    ConversationUpdate,
)
from app.core.errors import ConversationNotFoundError, FilmePersistenceError
from app.users.models import User

logger = logging.getLogger(__name__)


class ConversationsService:
    """Garante que uma conta só possa manipular suas próprias conversas."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def listar(self, user: User) -> list[ConversationRead]:
        conversations = await self._session.scalars(
            select(ChatConversation)
            .where(ChatConversation.user_id == user.id)
            .order_by(ChatConversation.updated_at.desc(), ChatConversation.id.desc())
        )
        return [self._to_read(conversation) for conversation in conversations]

    async def criar(self, data: ConversationCreate, user: User) -> ConversationDetail:
        user_id = user.id
        operation_id = (
            uuid5(NAMESPACE_URL, f"cinedata/conversations/{user_id}/{data.operacao_id}").hex
            if data.operacao_id else None
        )
        if operation_id:
            try:
                return self._to_detail(await self._get_conversation(operation_id, user_id))
            except ConversationNotFoundError:
                pass
        conversation = ChatConversation(id=operation_id, user_id=user_id, titulo=data.titulo)
        try:
            self._session.add(conversation)
            await self._session.commit()
        except SQLAlchemyError as error:
            await self._session.rollback()
            if operation_id and isinstance(error, IntegrityError):
                try:
                    return self._to_detail(await self._get_conversation(operation_id, user_id))
                except ConversationNotFoundError:
                    pass
            logger.error("Criação de conversa interrompida por falha de persistência.")
            raise FilmePersistenceError from error
        return self._to_detail(await self._get_conversation(conversation.id, user_id))

    async def obter(self, conversation_id: str, user: User) -> ConversationDetail:
        return self._to_detail(await self._get_conversation(conversation_id, user.id))

    async def atualizar(
        self, conversation_id: str, data: ConversationUpdate, user: User
    ) -> ConversationRead:
        conversation = await self._get_conversation(conversation_id, user.id)
        try:
            conversation.titulo = data.titulo
            await self._session.commit()
            await self._session.refresh(conversation)
        except SQLAlchemyError as error:
            await self._session.rollback()
            logger.error("Atualização de conversa interrompida por falha de persistência.")
            raise FilmePersistenceError from error
        return self._to_read(conversation)

    async def remover(self, conversation_id: str, user: User) -> None:
        conversation = await self._get_conversation(conversation_id, user.id)
        try:
            await self._session.delete(conversation)
            await self._session.commit()
        except SQLAlchemyError as error:
            await self._session.rollback()
            logger.error("Remoção de conversa interrompida por falha de persistência.")
            raise FilmePersistenceError from error

    async def anexar_mensagens(
        self, conversation_id: str, data: ConversationMessagesAppend, user: User
    ) -> ConversationDetail:
        user_id = user.id
        message_ids = {
            index: uuid5(
                NAMESPACE_URL,
                f"cinedata/conversations/{conversation_id}/{data.operacao_id}/{index}",
            ).hex
            for index in range(len(data.mensagens))
        } if data.operacao_id else {}
        try:
            # Reserve the row for this write before reading positions. An UPDATE
            # also obtains a write lock on SQLite, where SELECT FOR UPDATE has no effect.
            await self._session.execute(
                update(ChatConversation)
                .where(ChatConversation.id == conversation_id, ChatConversation.user_id == user_id)
                .values(updated_at=ChatConversation.updated_at)
                .execution_options(synchronize_session=False)
            )
            conversation = await self._get_conversation(conversation_id, user_id)
            if message_ids and set(message_ids.values()).issubset(
                message.id for message in conversation.messages
            ):
                existing = self._to_detail(conversation)
                await self._session.commit()
                return existing
            initial_position = len(conversation.messages)
            conversation.messages.extend(
                ChatMessage(
                    id=message_ids.get(index),
                    position=initial_position + index,
                    role=message.role,
                    content=message.content,
                    response_data=message.response_data,
                )
                for index, message in enumerate(data.mensagens)
            )
            conversation.updated_at = datetime.now()
            await self._session.commit()
        except ConversationNotFoundError:
            await self._session.rollback()
            raise
        except SQLAlchemyError as error:
            await self._session.rollback()
            if message_ids and isinstance(error, IntegrityError):
                current = await self._get_conversation(conversation_id, user_id)
                if set(message_ids.values()).issubset(m.id for m in current.messages):
                    return self._to_detail(current)
            logger.error("Gravação de mensagens interrompida por falha de persistência.")
            raise FilmePersistenceError from error
        return self._to_detail(await self._get_conversation(conversation_id, user_id))

    async def _get_conversation(self, conversation_id: str, user_id: str) -> ChatConversation:
        conversation = await self._session.scalar(
            select(ChatConversation)
            .where(ChatConversation.id == conversation_id, ChatConversation.user_id == user_id)
            .options(selectinload(ChatConversation.messages))
            .execution_options(populate_existing=True)
        )
        if conversation is None:
            raise ConversationNotFoundError
        return conversation

    @staticmethod
    def _to_read(conversation: ChatConversation) -> ConversationRead:
        return ConversationRead(
            id=conversation.id,
            titulo=conversation.titulo,
            created_at=conversation.created_at,
            updated_at=conversation.updated_at,
        )

    @classmethod
    def _to_detail(cls, conversation: ChatConversation) -> ConversationDetail:
        return ConversationDetail(
            **cls._to_read(conversation).model_dump(),
            mensagens=[
                ConversationMessageRead(
                    id=message.id,
                    role=message.role,
                    content=message.content,
                    response_data=message.response_data,
                    created_at=message.created_at,
                )
                for message in conversation.messages
            ],
        )
