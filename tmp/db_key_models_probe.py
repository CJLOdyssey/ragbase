import asyncio
import asyncpg


async def main() -> None:
    conn = await asyncpg.connect("postgresql://postgres:postgres@127.0.0.1:5433/ragbase")
    rows = await conn.fetch(
        """
        select provider, models, model_types, is_active
        from user_api_keys
        order by created_at
        """
    )
    for row in rows:
        print(dict(row))
    await conn.close()


asyncio.run(main())
