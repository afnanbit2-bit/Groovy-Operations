import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Badge } from '@kit/components/ui/badge'

/** Every portal view that has not been rebuilt in React yet. */
export function Placeholder({ title, view }: { title: string; view: string }) {
  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {title} <Badge variant="secondary">Not rebuilt yet</Badge>
        </CardTitle>
        <CardDescription>This screen still lives in the Vue portal ({view}.vue). Its logic and stores are already shared with this app.</CardDescription>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">Not rebuilt yet.</CardContent>
    </Card>
  )
}
