import asyncio
from pathlib import Path
from uuid import uuid4

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.conversations.schemas import ConversationCreate, ConversationMessagesAppend
from app.conversations.services import ConversationsService
from app.db.base import Base
from app.main import app  # noqa: F401
from app.users.models import User


async def test_gravacoes_repetidas_e_simultaneas_preservam_a_ordem(tmp_path: Path) -> None:
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'conversas.db'}")
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        async with sessions() as session:
            user = User(id="user-1", email="ana@example.com", nome="Ana", password_hash="hash")
            session.add(user)
            await session.commit()

        create = ConversationCreate(titulo="Minha conversa", operacao_id=uuid4())
        append = ConversationMessagesAppend.model_validate({
            "operacao_id": uuid4(),
            "mensagens": [
                {"role": "user", "content": "Pergunta"},
                {"role": "assistant", "content": "Resposta", "response_data": {"metadata": {}}},
            ],
        })
        async with sessions() as session:
            service = ConversationsService(session)
            first = await service.criar(create, user)
            saved = await service.anexar_mensagens(first.id, append, user)
        async with sessions() as session:
            service = ConversationsService(session)
            again = await service.criar(create, user)
            retried = await service.anexar_mensagens(again.id, append, user)
            separate = await service.anexar_mensagens(
                again.id, append.model_copy(update={"operacao_id": uuid4()}), user
            )
            assert len(await service.listar(user)) == 1

        assert first.id == again.id
        assert len(saved.mensagens) == 2
        assert retried.mensagens == saved.mensagens
        assert len(separate.mensagens) == 4

        async def save_another_pair() -> None:
            async with sessions() as session:
                await ConversationsService(session).anexar_mensagens(
                    first.id, append.model_copy(update={"operacao_id": uuid4()}), user
                )

        await asyncio.gather(*(save_another_pair() for _ in range(6)))
        async with sessions() as session:
            final = await ConversationsService(session).obter(first.id, user)
            assert [message.role for message in final.mensagens] == ["user", "assistant"] * 8
    finally:
        await engine.dispose()
