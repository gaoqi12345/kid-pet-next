import Link from 'next/link'
import { redirect } from 'next/navigation'
import { readSession } from '@/server/auth'
import { getBootstrapData } from '@/server/child'
import { getTeacherOverview } from '@/server/teacher'
import { TeacherClient } from '@/components/TeacherClient'

export default async function TeacherPage() {
  const session = await readSession()
  if (!session) redirect('/login')
  if (session.role !== 'teacher') {
    return (
      <div className="page home">
        <div className="bubble">当前登录的是家长账号</div>
        <div className="panel" style={{ textAlign: 'center', padding: '26px 18px' }}>
          <div style={{ fontSize: 56 }}>🧑‍🏫</div>
          <h2 style={{ marginTop: 8 }}>教师管理需要老师账号</h2>
          <p className="note">用老师邮箱登录后就能看到这个页面</p>
          <Link
            className="primary-btn"
            href="/login"
            style={{ display: 'block', marginTop: 16, textAlign: 'center', textDecoration: 'none' }}
          >
            用老师账号登录
          </Link>
          <Link
            href="/"
            className="ghost-btn"
            style={{ display: 'block', marginTop: 10, textAlign: 'center', textDecoration: 'none' }}
          >
            返回首页
          </Link>
        </div>
      </div>
    )
  }
  const initialBootstrap = getBootstrapData(session)
  const initialOverview = getTeacherOverview(session.classroomId)
  return <TeacherClient initialBootstrap={initialBootstrap} initialOverview={initialOverview} />
}
