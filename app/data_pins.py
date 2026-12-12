"""Resolve saved evidence within the caller's project transaction."""
from sqlalchemy import text


def pins(conn, project):
    rows = conn.execute(text("""
        SELECT v.id AS version_id, v.title, v.version, c.ordinal,
               c.begin_at, c.end_at,
               substring(v.body FROM c.begin_at+1 FOR c.end_at-c.begin_at) AS quote,
               NOT EXISTS (
                   SELECT FROM fp_data_versions n
                   WHERE n.project_id=v.project_id AND n.title=v.title AND n.version>v.version
               ) AS current
        FROM fp_data_pins p
        JOIN fp_data_chunks c USING (version_id, ordinal)
        JOIN fp_data_versions v ON v.id=p.version_id
        WHERE v.project_id=:project
        ORDER BY p.created_at, v.title, c.ordinal
    """), dict(project=project)).mappings()
    return [dict(row, version_id=str(row.version_id)) for row in rows]


def resolve(conn, project, refs):
    available = {(r['version_id'], r['ordinal']): r for r in pins(conn, project) if r['current']}
    rows = [available[(str(ref.version_id), ref.ordinal)] for ref in refs]
    if sum(len(r['quote']) for r in rows) > 3000:
        raise ValueError('超出分镜资料预算')
    return rows
