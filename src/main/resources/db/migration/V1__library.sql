create table books (
  id bigint generated always as identity primary key,
  title text not null,
  description text not null,
  planned int not null check (planned between 1 and 2000)
);
create table chapters (
  id bigint generated always as identity primary key,
  book_id bigint not null references books,
  position int not null check (position between 1 and 2000),
  title text not null,
  body text not null,
  published boolean not null default false,
  unique(book_id, position)
);
create table downloads (
  book_id bigint not null references books,
  format text not null check (format in ('pdf','epub')),
  object_key uuid not null,
  primary key(book_id,format)
);
