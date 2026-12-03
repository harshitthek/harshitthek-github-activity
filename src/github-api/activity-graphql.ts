import request, {assertNoGraphQLErrors} from '../utils/request';

export async function fetchActivityUser<T>(
    token: string,
    query: string,
    variables: Record<string, string>
): Promise<T> {
    const response = await request({Authorization: `bearer ${token}`}, {query, variables});
    assertNoGraphQLErrors(response, 'GitHub activity query failed');
    const user = response.data?.data?.user;
    if (!user) throw new Error('GitHub did not return a user');
    return user as T;
}
