import styled from "styled-components";

export const WorkspaceGrid = styled.div`
  width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(340px, 0.9fr);
  gap: 16px;
  align-items: start;

  > :only-child {
    grid-column: 1 / -1;
    width: min(760px, 100%);
  }

  @container admin-content (max-width: 960px) {
    grid-template-columns: 1fr;
  }
`;

export const WorkspacePrimary = styled.div`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

export const WorkspaceSecondary = styled.div`
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

/** A search field with its icon and buttons, one under another on phones. */
export const SearchForm = styled.form`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;

  > div {
    position: relative;
    flex: 1 1 260px;
    min-width: 0;
  }

  > div svg {
    position: absolute;
    left: 12px;
    top: 50%;
    width: 16px;
    height: 16px;
    color: var(--a-ink-3);
    transform: translateY(-50%);
    pointer-events: none;
  }

  > div input {
    padding-left: 36px;
  }

  @media (max-width: 640px) {
    > button {
      flex: 1 1 auto;
    }
  }
`;
